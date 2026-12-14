import { RequirePermission } from '../../common/permissions.js';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { MentionFilterDto } from '../mentions/mention-filter.js';
import { LocationsService } from './locations.service.js';

class MentionLocationDto {
  /** Area from the client's area master. Area and province both empty = back to automatic. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  area?: string | null;

  /** Province name, for a post outside the area master or when the area spans provinces. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  province?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string | null;
}

class DetectDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  afterId?: number;
}

@ApiTags('locations')
@Controller('projects/:projectId')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get('locations/options')
  options() {
    return this.locations.options();
  }

  /** Area deep dive: areas, provinces, cities, with the dashboard filter. */
  @Get('analytics/areas')
  @RequirePermission('demographics.view', 'overview.view')
  areas(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Query() filter: MentionFilterDto,
  ) {
    return this.locations.areas(projectId, filter);
  }

  /** Find places in the text of existing mentions; call again with nextId until done. */
  @Post('locations/detect')
  @RequirePermission('settings.manage')
  @HttpCode(HttpStatus.OK)
  detect(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Body() dto: DetectDto,
  ) {
    return this.locations.detect(projectId, dto.afterId ?? 0);
  }

  @Patch('mentions/:mentionId/location')
  @RequirePermission('locations.tag')
  setMentionLocation(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Param('mentionId', ParseIntPipe) mentionId: number,
    @Body() dto: MentionLocationDto,
  ) {
    return this.locations.setMentionLocation(projectId, mentionId, dto);
  }
}
