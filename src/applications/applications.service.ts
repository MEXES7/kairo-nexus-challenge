import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { ApplicationStatus, UserRole, User } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { UpdateStatusDto, CreateApplicationDto } from './dto/application.dto';

// Valid transitions map: current status -> allowed next statuses
export const VALID_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> =
  {
    [ApplicationStatus.APPLIED]: [
      ApplicationStatus.INTERVIEWING,
      ApplicationStatus.CLOSED,
    ],
    [ApplicationStatus.INTERVIEWING]: [
      ApplicationStatus.CONTRACTED,
      ApplicationStatus.CLOSED,
    ],
    [ApplicationStatus.CONTRACTED]: [
      ApplicationStatus.COMPLETED,
      ApplicationStatus.CLOSED,
    ],
    [ApplicationStatus.COMPLETED]: [],
    [ApplicationStatus.CLOSED]: [],
  };

// Statuses that require COMPANY or ADMIN role
export const PRIVILEGED_STATUSES: ApplicationStatus[] = [
  ApplicationStatus.INTERVIEWING,
  ApplicationStatus.CONTRACTED,
];

@Injectable()
export class ApplicationsService {
  private readonly logger = new Logger(ApplicationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
  ) {}

  async create(dto: CreateApplicationDto, id: string) {
    const applicant = await this.prisma.user.findUnique({
      where: { id },
    });
    if (!applicant) {
      throw new NotFoundException(`User with id ${id} not found`);
    }

    return this.prisma.application.create({
      data: {
        applicantId: id,
        jobTitle: dto.jobTitle,
        jobDescription: dto.jobDescription,
        companyName: dto.companyName,
        status: ApplicationStatus.APPLIED,
      },
      include: {
        applicant: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    });
  }

  async findOne(id: string) {
    const application = await this.prisma.application.findUnique({
      where: { id },
      include: {
        applicant: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
    });

    if (!application) {
      throw new NotFoundException(`Application with id ${id} not found`);
    }

    return application;
  }

  async updateStatus(id: string, dto: UpdateStatusDto, currentUser: User) {
    const application = await this.prisma.application.findUnique({
      where: { id },
      include: {
        applicant: { select: { id: true, name: true, email: true } },
      },
    });

    if (!application) {
      throw new NotFoundException(`Application with id ${id} not found`);
    }

    const { status: newStatus, contractUrl, metadata } = dto;
    const previousStatus = application.status;

    // Validate state machine transition
    this.validateTransition(previousStatus, newStatus);

    // Role-based access control for privileged transitions
    if (PRIVILEGED_STATUSES.includes(newStatus)) {
      if (
        currentUser.role !== UserRole.COMPANY &&
        currentUser.role !== UserRole.ADMIN
      ) {
        throw new ForbiddenException(
          `Only COMPANY or ADMIN roles can transition to ${newStatus}`,
        );
      }
    }

    // Block CONTRACTED without a valid contractUrl
    if (newStatus === ApplicationStatus.CONTRACTED) {
      const effectiveContractUrl = contractUrl || application.contractUrl;
      if (!effectiveContractUrl) {
        throw new BadRequestException(
          'A valid contractUrl is required to transition to CONTRACTED status',
        );
      }
    }

    // Execute status update + audit log in a single transaction
    const updatedApplication = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.application.update({
        where: { id },
        data: {
          status: newStatus,
          ...(contractUrl && { contractUrl }),
        },
        include: {
          applicant: { select: { id: true, name: true, email: true } },
        },
      });

      await tx.statusHistory.create({
        data: {
          applicationId: id,
          previousStatus,
          newStatus,
          changedById: currentUser.id,
          metadata: metadata
            ? typeof metadata === 'string'
              ? { note: metadata }
              : metadata
            : undefined,
        },
      });

      return updated;
    });

    this.logger.log(
      `Application ${id}: ${previousStatus} → ${newStatus} by user ${currentUser.id}`,
    );

    // Send email notification when status becomes CONTRACTED
    if (newStatus === ApplicationStatus.CONTRACTED) {
      const effectiveContractUrl = contractUrl || application.contractUrl;
      setImmediate(() => {
        this.emailService
          .sendContractedEmail({
            to: updatedApplication.applicant.email,
            applicantName: updatedApplication.applicant.name,
            jobTitle: updatedApplication.jobTitle,
            companyName: updatedApplication.companyName,
            contractUrl: effectiveContractUrl!,
          })
          .catch((err) =>
            this.logger.error(`Failed to send contract email: ${err.message}`),
          );
      });
    }

    return updatedApplication;
  }

  async getHistory(id: string) {
    const application = await this.prisma.application.findUnique({
      where: { id },
    });

    if (!application) {
      throw new NotFoundException(`Application with id ${id} not found`);
    }

    const history = await this.prisma.statusHistory.findMany({
      where: { applicationId: id },
      include: {
        changedBy: {
          select: { id: true, name: true, email: true, role: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return {
      applicationId: id,
      currentStatus: application.status,
      history,
    };
  }

  private validateTransition(
    from: ApplicationStatus,
    to: ApplicationStatus,
  ): void {
    const allowedTransitions = VALID_TRANSITIONS[from];

    if (!allowedTransitions.includes(to)) {
      throw new BadRequestException(
        `Invalid status transition from ${from} to ${to}. ` +
          `Allowed transitions: ${allowedTransitions.length > 0 ? allowedTransitions.join(', ') : 'none (terminal state)'}`,
      );
    }
  }
}
