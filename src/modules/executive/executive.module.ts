import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { AssistantModule } from '../assistant/assistant.module.js';
import { LocationsModule } from '../locations/locations.module.js';
import { MentionsModule } from '../mentions/mentions.module.js';
import { ExecutiveBriefService } from './executive-brief.service.js';
import { ExecutiveController } from './executive.controller.js';
import { ExecutiveService } from './executive.service.js';

@Module({
  imports: [AnalyticsModule, MentionsModule, AssistantModule, LocationsModule],
  controllers: [ExecutiveController],
  providers: [ExecutiveService, ExecutiveBriefService],
  exports: [ExecutiveService],
})
export class ExecutiveModule {}
