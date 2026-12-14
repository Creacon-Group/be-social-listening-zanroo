import { Module } from '@nestjs/common';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { AssistantModule } from '../assistant/assistant.module.js';
import { KeywordSuggestionsService } from './keyword-suggestions.service.js';

@Module({
  imports: [AssistantModule],
  controllers: [CategoriesController],
  providers: [CategoriesService, KeywordSuggestionsService],
  exports: [CategoriesService],
})
export class CategoriesModule {}
