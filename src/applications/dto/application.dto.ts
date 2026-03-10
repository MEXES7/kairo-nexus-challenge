import { IsEnum, IsOptional, IsString, IsUrl } from 'class-validator';
import { ApplicationStatus } from '@prisma/client';

export class UpdateStatusDto {
  @IsEnum(ApplicationStatus, {
    message: `Status must be one of: ${Object.values(ApplicationStatus).join(', ')}`,
  })
  status: ApplicationStatus;

  @IsOptional()
  @IsUrl({}, { message: 'contractUrl must be a valid URL' })
  contractUrl?: string;

  @IsOptional()
  @IsString()
  metadata?: Record<string, any> | string;
}

export class CreateApplicationDto {
  @IsString()
  jobTitle: string;

  @IsString()
  jobDescription?: string;

  @IsString()
  companyName: string;
}
