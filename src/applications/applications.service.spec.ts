import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ApplicationStatus, UserRole } from '@prisma/client';
import { ApplicationsService, VALID_TRANSITIONS } from './applications.service';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';

// ──────────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────────

const mockUser = (role: UserRole = UserRole.COMPANY) => ({
  id: 'user-1',
  email: 'company@test.com',
  password: 'hashedpassword',
  name: 'Company HR',
  role,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const mockApplicant = () => ({
  id: 'applicant-1',
  email: 'applicant@test.com',
  password: 'hashedpassword',
  name: 'Jane Doe',
  role: UserRole.APPLICANT,
});

const mockApplication = (
  status: ApplicationStatus = ApplicationStatus.APPLIED,
) => ({
  id: 'app-1',
  applicantId: 'applicant-1',
  applicant: mockApplicant(),
  status,
  contractUrl: null,
  jobTitle: 'Software Engineer',
  jobDescription: 'Job description here',
  companyName: 'Acme Corp',
  createdAt: new Date(),
  updatedAt: new Date(),
});

// ──────────────────────────────────────────────────────────────────────────────
// Mocks
// ──────────────────────────────────────────────────────────────────────────────

const mockPrismaService = {
  application: {
    create: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  statusHistory: {
    create: jest.fn(),
    findMany: jest.fn(),
  },
  user: {
    findUnique: jest.fn(),
  },
  $transaction: jest.fn(),
};

const mockEmailService = {
  sendContractedEmail: jest.fn().mockResolvedValue(undefined),
};

// ──────────────────────────────────────────────────────────────────────────────
// Tests
// ──────────────────────────────────────────────────────────────────────────────

describe('ApplicationsService', () => {
  let service: ApplicationsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ApplicationsService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: EmailService, useValue: mockEmailService },
      ],
    }).compile();

    service = module.get<ApplicationsService>(ApplicationsService);
    jest.clearAllMocks();
  });

  // ────────────────────────────────────────────────────────────────────────────
  // State machine transition map
  // ────────────────────────────────────────────────────────────────────────────
  describe('VALID_TRANSITIONS map', () => {
    it('allows APPLIED → INTERVIEWING', () => {
      expect(VALID_TRANSITIONS[ApplicationStatus.APPLIED]).toContain(
        ApplicationStatus.INTERVIEWING,
      );
    });

    it('allows APPLIED → CLOSED', () => {
      expect(VALID_TRANSITIONS[ApplicationStatus.APPLIED]).toContain(
        ApplicationStatus.CLOSED,
      );
    });

    it('allows INTERVIEWING → CONTRACTED', () => {
      expect(VALID_TRANSITIONS[ApplicationStatus.INTERVIEWING]).toContain(
        ApplicationStatus.CONTRACTED,
      );
    });

    it('allows CONTRACTED → COMPLETED', () => {
      expect(VALID_TRANSITIONS[ApplicationStatus.CONTRACTED]).toContain(
        ApplicationStatus.COMPLETED,
      );
    });

    it('blocks COMPLETED transitions (terminal state)', () => {
      expect(VALID_TRANSITIONS[ApplicationStatus.COMPLETED]).toHaveLength(0);
    });

    it('blocks CLOSED transitions (terminal state)', () => {
      expect(VALID_TRANSITIONS[ApplicationStatus.CLOSED]).toHaveLength(0);
    });

    it('does NOT allow APPLIED → CONTRACTED (skipping a step)', () => {
      expect(VALID_TRANSITIONS[ApplicationStatus.APPLIED]).not.toContain(
        ApplicationStatus.CONTRACTED,
      );
    });
  });

  // ────────────────────────────────────────────────────────────────────────────
  // create
  // ────────────────────────────────────────────────────────────────────────────
  describe('create', () => {
    it('creates an application when applicant exists', async () => {
      const app = mockApplication();
      mockPrismaService.user.findUnique.mockResolvedValue(mockApplicant());
      mockPrismaService.application.create.mockResolvedValue(app);

      const result = await service.create(
        {
          jobTitle: 'Software Engineer',
          jobDescription: 'Job description here',
          companyName: 'Acme Corp',
        },
        'applicant-1',
      );

      expect(result).toEqual(app);
      expect(mockPrismaService.application.create).toHaveBeenCalledTimes(1);
    });

    it('throws NotFoundException when applicant does not exist', async () => {
      mockPrismaService.user.findUnique.mockResolvedValue(null);

      await expect(
        service.create(
          {
            jobTitle: 'Engineer',
            jobDescription: 'Job description here',
            companyName: 'Corp',
          },
          'non-existent',
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ────────────────────────────────────────────────────────────────────────────
  // findOne
  // ────────────────────────────────────────────────────────────────────────────
  describe('findOne', () => {
    it('returns an application when it exists', async () => {
      const app = mockApplication();
      mockPrismaService.application.findUnique.mockResolvedValue(app);

      const result = await service.findOne('app-1');
      expect(result).toEqual(app);
    });

    it('throws NotFoundException when application does not exist', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(null);
      await expect(service.findOne('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  // ────────────────────────────────────────────────────────────────────────────
  // updateStatus – happy paths
  // ────────────────────────────────────────────────────────────────────────────
  describe('updateStatus – valid transitions', () => {
    const setupTransaction = (updatedApp: any) => {
      mockPrismaService.$transaction.mockImplementation(async (fn) => {
        mockPrismaService.application.update.mockResolvedValue(updatedApp);
        mockPrismaService.statusHistory.create.mockResolvedValue({});
        return fn({
          application: mockPrismaService.application,
          statusHistory: mockPrismaService.statusHistory,
        });
      });
    };

    it('transitions APPLIED → INTERVIEWING for COMPANY user', async () => {
      const app = mockApplication(ApplicationStatus.APPLIED);
      const updatedApp = { ...app, status: ApplicationStatus.INTERVIEWING };
      mockPrismaService.application.findUnique.mockResolvedValue(app);
      setupTransaction(updatedApp);

      const result = await service.updateStatus(
        'app-1',
        { status: ApplicationStatus.INTERVIEWING },
        mockUser(UserRole.COMPANY),
      );

      expect(result.status).toBe(ApplicationStatus.INTERVIEWING);
    });

    it('transitions APPLIED → INTERVIEWING for ADMIN user', async () => {
      const app = mockApplication(ApplicationStatus.APPLIED);
      const updatedApp = { ...app, status: ApplicationStatus.INTERVIEWING };
      mockPrismaService.application.findUnique.mockResolvedValue(app);
      setupTransaction(updatedApp);

      const result = await service.updateStatus(
        'app-1',
        { status: ApplicationStatus.INTERVIEWING },
        mockUser(UserRole.ADMIN),
      );

      expect(result.status).toBe(ApplicationStatus.INTERVIEWING);
    });

    it('transitions INTERVIEWING → CONTRACTED with contractUrl and sends email', async () => {
      const app = mockApplication(ApplicationStatus.INTERVIEWING);
      const updatedApp = {
        ...app,
        status: ApplicationStatus.CONTRACTED,
        contractUrl: 'https://contracts.example.com/123',
      };
      mockPrismaService.application.findUnique.mockResolvedValue(app);
      setupTransaction(updatedApp);

      const result = await service.updateStatus(
        'app-1',
        {
          status: ApplicationStatus.CONTRACTED,
          contractUrl: 'https://contracts.example.com/123',
        },
        mockUser(UserRole.COMPANY),
      );

      expect(result.status).toBe(ApplicationStatus.CONTRACTED);

      await new Promise((resolve) => setImmediate(resolve));

      expect(mockEmailService.sendContractedEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          contractUrl: 'https://contracts.example.com/123',
        }),
      );
    });

    it('uses existing contractUrl on application when none provided in dto', async () => {
      const app = {
        ...mockApplication(ApplicationStatus.INTERVIEWING),
        contractUrl: 'https://existing-contract.com/456',
      };
      const updatedApp = { ...app, status: ApplicationStatus.CONTRACTED };
      mockPrismaService.application.findUnique.mockResolvedValue(app);
      setupTransaction(updatedApp);

      await service.updateStatus(
        'app-1',
        { status: ApplicationStatus.CONTRACTED },
        mockUser(UserRole.COMPANY),
      );

      await new Promise((resolve) => setImmediate(resolve));

      expect(mockEmailService.sendContractedEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          contractUrl: 'https://existing-contract.com/456',
        }),
      );
    });

    it('does NOT send email for non-CONTRACTED transitions', async () => {
      const app = mockApplication(ApplicationStatus.APPLIED);
      const updatedApp = { ...app, status: ApplicationStatus.CLOSED };
      mockPrismaService.application.findUnique.mockResolvedValue(app);
      setupTransaction(updatedApp);

      await service.updateStatus(
        'app-1',
        { status: ApplicationStatus.CLOSED },
        mockUser(UserRole.ADMIN),
      );

      expect(mockEmailService.sendContractedEmail).not.toHaveBeenCalled();
    });
  });

  // ────────────────────────────────────────────────────────────────────────────
  // updateStatus – error cases
  // ────────────────────────────────────────────────────────────────────────────
  describe('updateStatus – error cases', () => {
    it('throws NotFoundException for non-existent application', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(null);

      await expect(
        service.updateStatus(
          'non-existent',
          { status: ApplicationStatus.INTERVIEWING },
          mockUser(),
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequestException for invalid transition (APPLIED → COMPLETED)', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(
        mockApplication(ApplicationStatus.APPLIED),
      );

      await expect(
        service.updateStatus(
          'app-1',
          { status: ApplicationStatus.COMPLETED },
          mockUser(UserRole.ADMIN),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException for transition from terminal COMPLETED state', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(
        mockApplication(ApplicationStatus.COMPLETED),
      );

      await expect(
        service.updateStatus(
          'app-1',
          { status: ApplicationStatus.CLOSED },
          mockUser(UserRole.ADMIN),
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ForbiddenException when APPLICANT tries to set INTERVIEWING', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(
        mockApplication(ApplicationStatus.APPLIED),
      );

      await expect(
        service.updateStatus(
          'app-1',
          { status: ApplicationStatus.INTERVIEWING },
          mockUser(UserRole.APPLICANT),
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws ForbiddenException when APPLICANT tries to set CONTRACTED', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(
        mockApplication(ApplicationStatus.INTERVIEWING),
      );

      await expect(
        service.updateStatus(
          'app-1',
          {
            status: ApplicationStatus.CONTRACTED,
            contractUrl: 'https://contract.com',
          },
          mockUser(UserRole.APPLICANT),
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException when transitioning to CONTRACTED without contractUrl', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(
        mockApplication(ApplicationStatus.INTERVIEWING),
      );

      await expect(
        service.updateStatus(
          'app-1',
          { status: ApplicationStatus.CONTRACTED },
          mockUser(UserRole.COMPANY),
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ────────────────────────────────────────────────────────────────────────────
  // getHistory
  // ────────────────────────────────────────────────────────────────────────────
  describe('getHistory', () => {
    it('returns status history for an existing application', async () => {
      const app = mockApplication();
      const historyEntries = [
        {
          id: 'hist-1',
          applicationId: 'app-1',
          previousStatus: null,
          newStatus: ApplicationStatus.APPLIED,
          changedById: 'user-1',
          changedBy: mockUser(),
          metadata: null,
          createdAt: new Date(),
        },
      ];

      mockPrismaService.application.findUnique.mockResolvedValue(app);
      mockPrismaService.statusHistory.findMany.mockResolvedValue(
        historyEntries,
      );

      const result = await service.getHistory('app-1');

      expect(result.applicationId).toBe('app-1');
      expect(result.currentStatus).toBe(ApplicationStatus.APPLIED);
      expect(result.history).toHaveLength(1);
    });

    it('throws NotFoundException for non-existent application', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(null);
      await expect(service.getHistory('non-existent')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('returns empty history array when no transitions have occurred', async () => {
      mockPrismaService.application.findUnique.mockResolvedValue(
        mockApplication(),
      );
      mockPrismaService.statusHistory.findMany.mockResolvedValue([]);

      const result = await service.getHistory('app-1');
      expect(result.history).toHaveLength(0);
    });
  });
});
