import { RequirePermission } from '../../common/permissions.js';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, ValidateNested } from 'class-validator';
import { type AuthUser, CurrentUser } from '../../common/auth.js';
import { RateLimit } from '../../common/rate-limit.js';
import { MentionFilterDto } from '../mentions/mention-filter.js';
import { ExecutiveBriefService } from './executive-brief.service.js';
import { ExecutiveService } from './executive.service.js';

class GenerateBriefDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => MentionFilterDto)
  filter: MentionFilterDto = { range: '30d' };
}

/** Executive summary: numbers computed live, the written brief generated on request. */
@ApiTags('executive')
@Controller('projects/:projectId/executive')
export class ExecutiveController {
  constructor(
    private readonly executive: ExecutiveService,
    private readonly briefs: ExecutiveBriefService,
  ) {}

  @Get()
  @RequirePermission('overview.view')
  summary(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Query() filter: MentionFilterDto,
  ) {
    return this.executive.summary(projectId, filter);
  }

  /** Big moments of a calendar year (default: the year of the filter's last day). */
  @Get('moments')
  @RequirePermission('overview.view')
  moments(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Query() filter: MentionFilterDto,
    @Query('year') year?: string,
  ) {
    const y = Number(year);
    return this.executive.bigMoments(
      projectId,
      filter,
      Number.isInteger(y) && y > 2000 && y < 2100 ? y : undefined,
    );
  }

  @Get('prices')
  @RequirePermission('overview.view')
  prices(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Query() filter: MentionFilterDto,
  ) {
    return this.executive.prices(projectId, filter);
  }

  /** The stored brief for this period and filter, or null. */
  @Get('brief')
  @RequirePermission('overview.view')
  async brief(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Query() filter: MentionFilterDto,
  ) {
    return { brief: await this.briefs.find(projectId, filter) };
  }

  /** Writes key messages, what happened / what to do and the action plan (20-60 s). */
  @Post('brief')
  @RequirePermission('insights.generate')
  @RateLimit(10)
  generate(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Body() dto: GenerateBriefDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.briefs.generate(projectId, dto.filter, user.id);
  }
}
