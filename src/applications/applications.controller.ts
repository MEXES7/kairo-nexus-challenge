import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { UserRole, type User } from '@prisma/client';
import { ApplicationsService } from './applications.service';
import { UpdateStatusDto, CreateApplicationDto } from './dto/application.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';

@Controller('applications')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ApplicationsController {
  constructor(private readonly applicationsService: ApplicationsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateApplicationDto, @CurrentUser() user: User) {
    return this.applicationsService.create(dto, user.id);
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    return this.applicationsService.findOne(id);
  }

  @Roles(UserRole.COMPANY, UserRole.ADMIN)
  @Patch(':id/status')
  @HttpCode(HttpStatus.OK)
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateStatusDto,
    @CurrentUser() currentUser: User,
  ) {
    const updated = await this.applicationsService.updateStatus(
      id,
      dto,
      currentUser,
    );
    return {
      message: `Application status updated to ${updated.status}`,
      application: updated,
    };
  }

  @Get(':id/history')
  async getHistory(@Param('id') id: string) {
    return this.applicationsService.getHistory(id);
  }
}
