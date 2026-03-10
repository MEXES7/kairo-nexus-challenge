import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { EmailService } from './email.service';

// Mock the Resend SDK
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: {
      send: jest.fn(),
    },
  })),
}));

describe('EmailService', () => {
  let service: EmailService;
  let mockResendSend: jest.Mock;

  const mockConfigService = {
    get: jest.fn((key: string, defaultValue?: string) => {
      const config: Record<string, string> = {
        RESEND_API_KEY: 're_test_key',
        EMAIL_FROM: 'noreply@test.com',
      };
      return config[key] ?? defaultValue;
    }),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmailService,
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<EmailService>(EmailService);

    // Access the mocked Resend instance send function
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Resend } = require('resend');
    const resendInstance =
      Resend.mock.results[Resend.mock.results.length - 1].value;
    mockResendSend = resendInstance.emails.send;

    jest.clearAllMocks();
  });

  describe('sendContractedEmail', () => {
    const emailDto = {
      to: 'applicant@test.com',
      applicantName: 'Jane Doe',
      jobTitle: 'Software Engineer',
      companyName: 'Acme Corp',
      contractUrl: 'https://contracts.example.com/123',
    };

    it('sends email successfully on first attempt', async () => {
      mockResendSend.mockResolvedValue({
        data: { id: 'email-id-1' },
        error: null,
      });

      await expect(
        service.sendContractedEmail(emailDto),
      ).resolves.not.toThrow();
      expect(mockResendSend).toHaveBeenCalledTimes(1);
      expect(mockResendSend).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'applicant@test.com',
          subject: expect.stringContaining('Contract Ready'),
          html: expect.stringContaining('https://contracts.example.com/123'),
        }),
      );
    });

    it('includes applicant name in email html', async () => {
      mockResendSend.mockResolvedValue({
        data: { id: 'email-id-2' },
        error: null,
      });

      await service.sendContractedEmail(emailDto);

      const call = mockResendSend.mock.calls[0][0];
      expect(call.html).toContain('Jane Doe');
    });

    it('includes job title and company in subject', async () => {
      mockResendSend.mockResolvedValue({
        data: { id: 'email-id-3' },
        error: null,
      });

      await service.sendContractedEmail(emailDto);

      const call = mockResendSend.mock.calls[0][0];
      expect(call.subject).toContain('Software Engineer');
      expect(call.subject).toContain('Acme Corp');
    });

    it('retries on failure and succeeds on second attempt', async () => {
      jest.spyOn(service as any, 'sleep').mockResolvedValue(undefined);

      mockResendSend
        .mockResolvedValueOnce({
          data: null,
          error: { message: 'Rate limit exceeded' },
        })
        .mockResolvedValueOnce({ data: { id: 'email-id-retry' }, error: null });

      await expect(
        service.sendContractedEmail(emailDto),
      ).resolves.not.toThrow();
      expect(mockResendSend).toHaveBeenCalledTimes(2);
    });

    it('retries up to MAX_RETRIES times then silently fails', async () => {
      jest.spyOn(service as any, 'sleep').mockResolvedValue(undefined);

      mockResendSend.mockResolvedValue({
        data: null,
        error: { message: 'Service unavailable' },
      });

      // Should not throw even after all retries fail
      await expect(
        service.sendContractedEmail(emailDto),
      ).resolves.not.toThrow();
      expect(mockResendSend).toHaveBeenCalledTimes(3); // MAX_RETRIES = 3
    });

    it('handles thrown errors during send and retries', async () => {
      jest.spyOn(service as any, 'sleep').mockResolvedValue(undefined);

      mockResendSend
        .mockRejectedValueOnce(new Error('Network timeout'))
        .mockResolvedValueOnce({
          data: { id: 'email-recovered' },
          error: null,
        });

      await expect(
        service.sendContractedEmail(emailDto),
      ).resolves.not.toThrow();
      expect(mockResendSend).toHaveBeenCalledTimes(2);
    });
  });
});
