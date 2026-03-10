import { PrismaClient, UserRole, ApplicationStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...');

  const hashedPassword = await bcrypt.hash('password123', 10);

  // Create test users
  const admin = await prisma.user.upsert({
    where: { email: 'admin@example.com' },
    update: {},
    create: {
      email: 'admin@example.com',
      name: 'Admin User',
      password: hashedPassword,
      role: UserRole.ADMIN,
    },
  });

  const company = await prisma.user.upsert({
    where: { email: 'hr@acme.com' },
    update: {},
    create: {
      email: 'hr@kairo-nexus.com',
      name: 'Kairo Nexus HR',
      password: hashedPassword,
      role: UserRole.COMPANY,
    },
  });

  const applicant = await prisma.user.upsert({
    where: { email: 'jane@applicant.com' },
    update: {},
    create: {
      email: 'abdulmalikolaoye80@gmail.com',
      name: 'Abdulmalik Olaoye',
      password: hashedPassword,
      role: UserRole.APPLICANT,
    },
  });

  // Create a sample application
  const application = await prisma.application.create({
    data: {
      applicantId: applicant.id,
      jobTitle: 'Senior Software Engineer',
      jobDescription:
        'We are looking for a Senior Software Engineer to join our team.',
      companyName: 'Kairo Nexus',
      status: ApplicationStatus.APPLIED,
    },
  });

  // Log initial status
  await prisma.statusHistory.create({
    data: {
      applicationId: application.id,
      previousStatus: null,
      newStatus: ApplicationStatus.APPLIED,
      changedById: applicant.id,
      metadata: { note: 'Application submitted' },
    },
  });

  console.log('✅ Seed complete!');
  console.log('\n📋 Test User IDs (use for JWT generation):');
  console.log(`  ADMIN:     ${admin.id}`);
  console.log(`  COMPANY:   ${company.id}`);
  console.log(`  APPLICANT: ${applicant.id}`);
  console.log(`\n📄 Sample Application ID: ${application.id}`);
  console.log('\n🔑 Generate a JWT token with:');
  console.log(
    '  Use jwt.io with your JWT_SECRET and payload: { "sub": "<userId>", "email": "<email>", "role": "<role>" }',
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
