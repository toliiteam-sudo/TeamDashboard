require('../config/loadEnv');
const fs = require('fs');
const path = require('path');
const { PutObjectCommand } = require('@aws-sdk/client-s3');
const { sequelize, TicketAttachment } = require('../models/sql');
const {
  uploadsDir,
  isS3Enabled,
  getS3Config,
  getS3Client,
  buildObjectKey,
  inferContentType,
  headAttachmentExists,
} = require('../services/objectStorage');

async function run() {
  const dryRun = process.argv.includes('--dry-run');
  if (!isS3Enabled()) {
    throw new Error(
      'S3 storage is not configured. Set STORAGE_PROVIDER=s3 and S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY.'
    );
  }

  await sequelize.authenticate();
  const attachments = await TicketAttachment.findAll({ order: [['id', 'ASC']] });
  console.log(`Found ${attachments.length} attachment record(s) in database.`);

  const cfg = getS3Config();
  const client = getS3Client();

  let uploaded = 0;
  let alreadyInS3 = 0;
  let missingLocal = 0;

  for (const att of attachments) {
    const filename = path.basename(String(att.filename || ''));
    if (!filename) continue;
    const localPath = path.join(uploadsDir, filename);
    const existsInS3 = await headAttachmentExists(filename);

    if (existsInS3) {
      alreadyInS3 += 1;
      console.log(`[OK] Already in S3: ${filename}`);
      continue;
    }

    if (!fs.existsSync(localPath)) {
      missingLocal += 1;
      console.warn(`[WARN] Local file missing for attachment #${att.id}: ${filename}`);
      continue;
    }

    if (dryRun) {
      console.log(`[DRY-RUN] Would upload ${filename} -> s3://${cfg.bucket}/${buildObjectKey(filename)}`);
      continue;
    }

    const body = fs.readFileSync(localPath);
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: buildObjectKey(filename),
        Body: body,
        ContentType: inferContentType(att.originalName || filename),
      })
    );

    const verified = await headAttachmentExists(filename);
    if (!verified) {
      throw new Error(`Verification failed after uploading ${filename} to S3.`);
    }
    uploaded += 1;
    console.log(`[UPLOADED] ${filename} -> s3://${cfg.bucket}/${buildObjectKey(filename)}`);
  }

  console.log(
    JSON.stringify({
      dryRun,
      totalAttachments: attachments.length,
      uploaded,
      alreadyInS3,
      missingLocal,
    })
  );
}

run()
  .then(() => sequelize.close())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('Upload migration failed:', err.message);
    await sequelize.close().catch(() => {});
    process.exit(1);
  });
