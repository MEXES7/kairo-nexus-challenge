import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

export interface SendContractEmailDto {
  to: string;
  applicantName: string;
  jobTitle: string;
  companyName: string;
  contractUrl: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly resend: Resend;
  private readonly fromEmail: string;
  private readonly MAX_RETRIES = 3;
  private readonly RETRY_DELAY_MS = 1000;

  constructor(private readonly configService: ConfigService) {
    this.logger.log(`FROM EMAIL: ${this.fromEmail}`);
    this.resend = new Resend(this.configService.get<string>('RESEND_API_KEY'));
    this.fromEmail = this.configService.get<string>(
      'EMAIL_FROM',
      'noreply@example.com',
    );
    this.logger.log(`FROM EMAIL MAlik: ${this.fromEmail}`);
  }

  async sendContractedEmail(dto: SendContractEmailDto): Promise<void> {
    const { to, applicantName, jobTitle, companyName, contractUrl } = dto;

    const subject = `🎉 Contract Ready - ${jobTitle} at ${companyName}`;
    const html = this.buildContractEmailHtml(
      applicantName,
      jobTitle,
      companyName,
      contractUrl,
    );

    await this.sendWithRetry(to, subject, html);
  }

  private async sendWithRetry(
    to: string,
    subject: string,
    html: string,
    attempt = 1,
  ): Promise<void> {
    try {
      this.logger.log(
        `Sending email to ${to} (attempt ${attempt}/${this.MAX_RETRIES})`,
      );

      const result = await this.resend.emails.send({
        from: this.fromEmail,
        to,
        subject,
        html,
      });

      if (result.error) {
        throw new Error(`Resend API error: ${result.error.message}`);
      }

      this.logger.log(
        `Email sent successfully to ${to}, id: ${result.data?.id}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to send email (attempt ${attempt}): ${error.message}`,
      );

      if (attempt < this.MAX_RETRIES) {
        const delay = this.RETRY_DELAY_MS * attempt;
        this.logger.log(`Retrying in ${delay}ms...`);
        await this.sleep(delay);
        return this.sendWithRetry(to, subject, html, attempt + 1);
      }

      // Log final failure but don't throw — email failure should not block status transition
      this.logger.error(
        `Email delivery failed after ${this.MAX_RETRIES} attempts for ${to}. Manual follow-up required.`,
      );
    }
  }

  private buildContractEmailHtml(
    applicantName: string,
    jobTitle: string,
    companyName: string,
    contractUrl: string,
  ): string {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Contract Ready</title>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; }
          .header { background: #4F46E5; color: white; padding: 24px; border-radius: 8px 8px 0 0; }
          .content { background: #f9fafb; padding: 24px; }
          .cta-button {
            display: inline-block;
            background: #4F46E5;
            color: white !important;
            padding: 12px 28px;
            border-radius: 6px;
            text-decoration: none;
            font-weight: bold;
            margin: 16px 0;
          }
          .footer { background: #e5e7eb; padding: 16px; border-radius: 0 0 8px 8px; font-size: 12px; color: #6b7280; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>🎉 Congratulations, ${applicantName}!</h1>
        </div>
        <div class="content">
          <p>Great news! Your application for <strong>${jobTitle}</strong> at <strong>${companyName}</strong> has progressed to the contract stage.</p>
          <p>Please review and sign your contract at the link below:</p>
          <a href="${contractUrl}" class="cta-button">View & Sign Contract</a>
          <p>If the button above doesn't work, copy and paste this URL into your browser:</p>
          <p><a href="${contractUrl}">${contractUrl}</a></p>
          <p>Please complete the contract signing process as soon as possible.</p>
          <p>If you have any questions, please don't hesitate to reach out.</p>
          <p>Best regards,<br/><strong>${companyName} Hiring Team</strong></p>
        </div>
        <div class="footer">
          <p>This email was sent regarding your job application. If you believe you received this in error, please contact support.</p>
        </div>
      </body>
      </html>
    `;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
