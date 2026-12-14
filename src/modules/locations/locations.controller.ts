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
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MentionFilterDto } from '../mentions/mention-filter.js';
import type { AreaGroups } from './areas.js';
import { LocationsService } from './locations.service.js';

class MentionLocationDto {
  /** Province name, or null to go back to the automatic location. */
  @ValidateIf((o: MentionLocationDto) => o.province !== null)
  @IsString()
  @MaxLength(60)
  province!: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string | null;
}

class AreaGroupsDto {
  /** { area: [province names] }, or null for the default grouping. */
  @ValidateIf((o: AreaGroupsDto) => o.groups !== null)
  @IsObject()
  groups!: AreaGroups | null;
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
  options(@Param('projectId', ParseIntPipe) projectId: number) {
    return this.locations.options(projectId);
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

  @Put('locations/area-groups')
  @RequirePermission('settings.manage')
  setAreaGroups(
    @Param('projectId', ParseIntPipe) projectId: number,
    @Body() dto: AreaGroupsDto,
  ) {
    return this.locations.setAreaGroups(projectId, dto.groups);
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
