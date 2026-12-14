import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type { BatchConfig } from './geo.service.js';
import {
  type BrandKpi,
  brandKpis,
  groupKpis,
  type ResponseRow,
  topDomains,
} from './geo-metrics.js';

const monthWib = (d: Date) =>
  new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 7);

/** Read side of GEO: KPIs per model x mode, competitors, cited domains and response drill-down. */
@Injectable()
export class GeoAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Valid (succeeded, evaluated) responses of a batch with their latest evaluation. */
  private async rows(batchId: number, filter: { category?: string } = {}) {
    const runs = await this.prisma.geoRun.findMany({
      where: {
        batchId,
        status: 'SUCCEEDED',
        ...(filter.category && {
          promptVersion: { prompt: { category: filter.category as never } },
        }),
      },
      select: {
        id: true,
        model: true,
        mode: true,
        citations: { select: { domain: true, ownedBy: true } },
        evaluations: {
          orderBy: { id: 'desc' },
          take: 1,
          select: { version: true, results: true },
        },
      },
    });
    return runs;
  }

  private toRows(
    runs: Awaited<ReturnType<GeoAnalyticsService['rows']>>,
    config: BatchConfig,
  ): ResponseRow[] {
    return runs
      .filter((r) => r.evaluations.length)
      .map((r) => ({
        runId: r.id,
        model: r.model,
        mode: r.mode,
        citationsSupported: config.combos.some(
          (c) => c.model === r.model && c.mode === r.mode && c.citations,
        ),
        citations: r.citations,
        results: r.evaluations[0].results,
      }));
  }

  private async batchOf(projectId: number, batchId?: number) {
    const b = batchId
      ? await this.prisma.geoBatch.findFirst({
          where: { id: batchId, projectId },
        })
      : // default: the latest monthly run; manual runs are opened explicitly
        ((await this.prisma.geoBatch.findFirst({
          where: { projectId, kind: 'monthly' },
          orderBy: { period: 'desc' },
        })) ??
        (await this.prisma.geoBatch.findFirst({
          where: { projectId },
          orderBy: { startedAt: 'desc' },
        })));
    if (batchId && !b) throw new NotFoundException('Batch not found');
    return b;
  }

  /**
   * Delta ranking of brands in AI answers: the latest monthly run against the monthly run `months`
   * earlier (or the closest earlier one), per model x mode. Brands rank by recommendation rate, then
   * mention rate (ties share a rank). Runs with different prompts or models are flagged.
   */
  async ranking(projectId: number, months: number) {
    const latest = await this.prisma.geoBatch.findFirst({
      where: { projectId, kind: 'monthly' },
      orderBy: { period: 'desc' },
    });
    if (!latest?.period)
      return {
        months,
        current: null,
        previous: null,
        comparable: false,
        groups: [],
      };
    const [y, m] = latest.period.split('-').map(Number);
    const t = y * 12 + (m - 1) - months;
    const target = `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
    const prev = await this.prisma.geoBatch.findFirst({
      where: { projectId, kind: 'monthly', period: { lte: target } },
      orderBy: { period: 'desc' },
    });
    const config = latest.config as unknown as BatchConfig;
    const rows = this.toRows(await this.rows(latest.id), config);
    const pconfig = prev ? (prev.config as unknown as BatchConfig) : null;
    const prows =
      prev && pconfig ? this.toRows(await this.rows(prev.id), pconfig) : [];
    const same = (a: unknown[], b: unknown[]) =>
      JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const comparable =
      !!pconfig && same(pconfig.promptVersionIds, config.promptVersionIds);

    const ranked = (list: BrandKpi[]) => {
      const score = (b: BrandKpi) => [
        b.recommendationRate ?? 0,
        b.mentionRate ?? 0,
      ];
      const sorted = [...list].sort((a, b) => {
        const [ra, ma] = score(a);
        const [rb, mb] = score(b);
        return rb - ra || mb - ma;
      });
      const out = new Map<string, number>();
      sorted.forEach((b, i) => {
        const p = sorted[i - 1];
        const tie = p && score(p).join() === score(b).join();
        out.set(key(b), tie ? out.get(key(p))! : i + 1);
      });
      return out;
    };
    const key = (b: BrandKpi) => (b.isTarget ? 'target' : `b${b.brandId}`);

    const groups = config.combos.map((c) => {
      const now = brandKpis(
        rows.filter((r) => r.model === c.model && r.mode === c.mode),
      );
      const before = brandKpis(
        prows.filter((r) => r.model === c.model && r.mode === c.mode),
      );
      const rNow = ranked(now);
      const rBefore = ranked(before);
      const beforeOf = new Map(before.map((b) => [key(b), b]));
      return {
        model: c.model,
        mode: c.mode,
        responses: rows.filter((r) => r.model === c.model && r.mode === c.mode)
          .length,
        previousResponses: prows.filter(
          (r) => r.model === c.model && r.mode === c.mode,
        ).length,
        brands: now
          .map((b) => {
            const p = beforeOf.get(key(b));
            const rank = rNow.get(key(b))!;
            const rankPrev = p ? rBefore.get(key(b))! : null;
            return {
              name: b.name,
              isTarget: b.isTarget,
              rank,
              rankPrev,
              deltaRank: rankPrev === null ? null : rankPrev - rank,
              recommendationRate: b.recommendationRate,
              recommendationRatePrev: p?.recommendationRate ?? null,
              mentionRate: b.mentionRate,
              mentionRatePrev: p?.mentionRate ?? null,
              sov: b.sov,
            };
          })
          .sort((a, b) => a.rank - b.rank),
      };
    });
    return {
      months,
      current: latest.period,
      previous: prev?.period ?? null,
      comparable,
      groups,
    };
  }

  /**
   * KPIs per model x mode (knowledge and search never mixed), with sample sizes, and the previous
   * month for comparison only when prompts, models and evaluation version are the same.
   */
  async overview(projectId: number, batchId?: number, category?: string) {
    const batch = await this.batchOf(projectId, batchId);
    if (!batch) return { batch: null, groups: [], previous: null };
    const config = batch.config as unknown as BatchConfig;
    const rows = this.toRows(await this.rows(batch.id, { category }), config);

    const groups = config.combos.map((c) => {
      const mine = rows.filter((r) => r.model === c.model && r.mode === c.mode);
      return {
        model: c.model,
        key: c.key,
        mode: c.mode,
        citationsSupported: c.citations,
        ...groupKpis(mine),
        domains: c.citations ? topDomains(mine, 15) : [],
      };
    });

    // Month-on-month comparison only between monthly runs.
    const prev =
      batch.kind === 'monthly' && batch.period
        ? await this.prisma.geoBatch.findFirst({
            where: { projectId, kind: 'monthly', period: { lt: batch.period } },
            orderBy: { period: 'desc' },
          })
        : null;
    let previous = null;
    if (prev) {
      const pc = prev.config as unknown as BatchConfig;
      const same = (a: unknown[], b: unknown[]) =>
        JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
      const comparable =
        same(pc.promptVersionIds, config.promptVersionIds) &&
        same(
          pc.combos.map((c) => `${c.model}:${c.mode}`),
          config.combos.map((c) => `${c.model}:${c.mode}`),
        ) &&
        pc.evaluationVersion === config.evaluationVersion;
      const prows = this.toRows(await this.rows(prev.id, { category }), pc);
      previous = {
        period: prev.period,
        comparable,
        groups: pc.combos.map((c) => {
          const k = groupKpis(
            prows.filter((r) => r.model === c.model && r.mode === c.mode),
          );
          return {
            model: c.model,
            mode: c.mode,
            mentionRate: k.mentionRate,
            recommendationRate: k.recommendationRate,
            sov: k.sov,
            validResponses: k.validResponses,
          };
        }),
      };
    }

    return {
      batch: {
        id: batch.id,
        period: batch.period,
        kind: batch.kind,
        label: batch.label,
        status: batch.status,
        total: batch.total,
        evaluator: config.evaluator,
        evaluationVersion: config.evaluationVersion,
        runsPerPrompt: config.runsPerPrompt,
        prompts: config.promptVersionIds.length,
      },
      groups,
      previous,
    };
  }

  /** Prompt explorer: one row per run with the target's result. */
  async runs(
    projectId: number,
    q: {
      batchId?: number;
      model?: string;
      mode?: string;
      status?: string;
      mentioned?: string;
      page?: number;
    },
  ) {
    const batch = await this.batchOf(projectId, q.batchId);
    if (!batch) return { items: [], total: 0, page: 1, pageSize: 50 };
    const pageSize = 50;
    const page = Math.max(1, q.page ?? 1);
    const where = {
      batchId: batch.id,
      ...(q.model && { model: q.model }),
      ...(q.mode && { mode: q.mode as never }),
      ...(q.status && { status: q.status as never }),
    };
    const runs = await this.prisma.geoRun.findMany({
      where,
      orderBy: [
        { promptVersionId: 'asc' },
        { model: 'asc' },
        { mode: 'asc' },
        { runNo: 'asc' },
      ],
      select: {
        id: true,
        model: true,
        mode: true,
        runNo: true,
        status: true,
        errorType: true,
        errorMessage: true,
        latencyMs: true,
        promptVersion: {
          select: {
            id: true,
            version: true,
            text: true,
            prompt: { select: { id: true, category: true, branded: true } },
          },
        },
        _count: { select: { citations: true } },
        evaluations: {
          orderBy: { id: 'desc' },
          take: 1,
          select: { results: { where: { isTarget: true } } },
        },
      },
    });
    const items = runs
      .map((r) => {
        const t = r.evaluations[0]?.results[0] ?? null;
        return {
          id: r.id,
          model: r.model,
          mode: r.mode,
          runNo: r.runNo,
          status: r.status,
          errorType: r.errorType,
          errorMessage: r.errorMessage,
          latencyMs: r.latencyMs,
          citations: r._count.citations,
          prompt: {
            id: r.promptVersion.prompt.id,
            version: r.promptVersion.version,
            text: r.promptVersion.text,
            category: r.promptVersion.prompt.category,
            branded: r.promptVersion.prompt.branded,
          },
          target: t && {
            mentioned: t.mentioned,
            recommendation: t.recommendation,
            position: t.position,
            listSize: t.listSize,
            sentiment: t.sentiment,
          },
        };
      })
      .filter((r) =>
        q.mentioned === 'yes'
          ? r.target?.mentioned
          : q.mentioned === 'no'
            ? r.target && !r.target.mentioned
            : true,
      );
    return {
      items: items.slice((page - 1) * pageSize, page * pageSize),
      total: items.length,
      page,
      pageSize,
    };
  }

  /** Everything behind one run: prompt, raw answer, citations and all evaluation versions. */
  async run(projectId: number, runId: number) {
    const r = await this.prisma.geoRun.findFirst({
      where: { id: runId, projectId },
      include: {
        promptVersion: {
          include: { prompt: { select: { category: true, branded: true } } },
        },
        citations: true,
        evaluations: { orderBy: { id: 'desc' }, include: { results: true } },
      },
    });
    if (!r) throw new NotFoundException('Run not found');
    return r;
  }

  /**
   * Compact AI visibility for other parts of the app (Summary, Competitive insights, AI Insights,
   * reports, assistant). Uses the latest monthly run whose month is not after `periodEnd`
   * (YYYY-MM-DD), else the latest monthly run. Manual runs are never used here. Null = no run yet.
   */
  async summaryFor(projectId: number, periodEnd?: string) {
    const month = periodEnd?.slice(0, 7);
    const batch =
      (month
        ? await this.prisma.geoBatch.findFirst({
            where: { projectId, kind: 'monthly', period: { lte: month } },
            orderBy: { period: 'desc' },
          })
        : null) ??
      (await this.prisma.geoBatch.findFirst({
        where: { projectId, kind: 'monthly' },
        orderBy: { period: 'desc' },
      })) ??
      // No monthly run yet (e.g. a new client): show the latest manual run instead.
      (await this.prisma.geoBatch.findFirst({
        where: { projectId, kind: 'adhoc' },
        orderBy: { startedAt: 'desc' },
      }));
    if (!batch) return null;
    const o = await this.overview(projectId, batch.id);
    const label = (model: string, mode: string) =>
      `${model.toLowerCase().includes('gemini') ? 'Gemini' : model.toLowerCase().includes('gpt') ? 'GPT' : model} ${mode === 'SEARCH' ? 'Search' : 'Knowledge'}`;
    return {
      run: {
        id: batch.id,
        // Manual runs have no period; use their start month (WIB) so "run {period}" texts still read.
        period: batch.period ?? monthWib(batch.startedAt),
        kind: batch.kind,
        label: batch.label,
        status: batch.status,
        finishedAt: batch.finishedAt,
        prompts: o.batch?.prompts ?? 0,
      },
      note: 'AI answers from a monthly benchmark of consumer questions; not affected by social listening filters.',
      groups: o.groups.map((g) => ({
        label: label(g.model, g.mode),
        model: g.model,
        mode: g.mode,
        validResponses: g.validResponses,
        mentionRate: g.mentionRate,
        recommendationRate: g.recommendationRate,
        avgPosition: g.avgPosition,
        sov: g.sov,
        citationsSupported: g.citationsSupported,
        ownedCitationRate: g.ownedCitationRate,
        anyCitationRate: g.anyCitationRate,
        brands: g.brands.map((b) => ({
          name: b.name,
          isTarget: b.isTarget,
          brandId: b.brandId,
          mentionRate: b.mentionRate,
          recommendationRate: b.recommendationRate,
          avgPosition: b.avgPosition,
          sov: b.sov,
        })),
        topDomains: g.domains.slice(0, 5).map((d) => ({
          domain: d.domain,
          responses: d.responses,
          owned: d.ownedBy === 'TARGET',
        })),
      })),
    };
  }

  /** Evidence quotes from a run's evaluations (for the assistant): what the AI said about each brand. */
  async quotes(
    projectId: number,
    batchId: number,
    opts: { brand?: string; limit?: number } = {},
  ) {
    const rows = await this.prisma.geoBrandResult.findMany({
      where: {
        mentioned: true,
        evidence: { not: null },
        ...(opts.brand && { name: opts.brand }),
        evaluation: { run: { batchId, projectId, status: 'SUCCEEDED' } },
      },
      orderBy: { id: 'desc' },
      take: 200,
      select: {
        name: true,
        recommendation: true,
        evidence: true,
        evaluationId: true,
        evaluation: {
          select: {
            run: {
              select: {
                id: true,
                model: true,
                mode: true,
                promptVersion: { select: { text: true } },
              },
            },
          },
        },
      },
    });
    // keep only the latest evaluation per run, then prefer recommendations
    const latestEval = new Map<number, number>();
    for (const r of rows) {
      const runId = r.evaluation.run.id;
      latestEval.set(
        runId,
        Math.max(latestEval.get(runId) ?? 0, r.evaluationId),
      );
    }
    const rank = (x: string) =>
      x === 'RECOMMENDED' ? 0 : x === 'NEGATIVE' ? 1 : 2;
    return rows
      .filter((r) => latestEval.get(r.evaluation.run.id) === r.evaluationId)
      .sort((a, b) => rank(a.recommendation) - rank(b.recommendation))
      .slice(0, opts.limit ?? 8)
      .map((r) => ({
        brand: r.name,
        recommendation: r.recommendation,
        model: r.evaluation.run.model,
        mode: r.evaluation.run.mode,
        question: r.evaluation.run.promptVersion.text,
        quote: r.evidence,
      }));
  }
}
