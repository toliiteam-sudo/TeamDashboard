const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });
require('dotenv').config();
const fs = require('fs');
const { pipeline } = require('stream/promises');
const { HeadObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getS3Config, getS3Client, buildObjectKey } = require('../services/objectStorage');

function parseArgs(argv) {
  const dryRun = argv.includes('--dry-run');
  const backupIdx = argv.indexOf('--backup');
  const outIdx = argv.indexOf('--out');

  if (backupIdx < 0 || !argv[backupIdx + 1]) {
    throw new Error('Missing required argument: --backup <backup-directory>');
  }

  const backupDir = path.resolve(argv[backupIdx + 1]);
  const outDir =
    outIdx >= 0 && argv[outIdx + 1]
      ? path.resolve(argv[outIdx + 1])
      : path.join(backupDir, 'attachments');

  return { dryRun, backupDir, outDir };
}

function validateSafeFilename(rawFilename) {
  const raw = String(rawFilename || '');
  if (!raw || raw.includes('/') || raw.includes('\\') || raw === '.' || raw === '..') {
    throw new Error(`Unsafe attachment filename rejected: "${raw}"`);
  }
  const safeName = path.basename(raw);
  if (safeName !== raw) {
    throw new Error(`Unsafe attachment filename rejected: "${raw}"`);
  }
  return safeName;
}

function resolveSafeOutputPath(outDir, safeName) {
  const resolvedOut = path.resolve(outDir);
  const destPath = path.resolve(resolvedOut, safeName);
  if (!destPath.startsWith(resolvedOut + path.sep)) {
    throw new Error(`Path traversal rejected for output path: "${destPath}"`);
  }
  return destPath;
}

function isNotFoundError(err) {
  return (
    err?.$metadata?.httpStatusCode === 404 ||
    err?.name === 'NoSuchKey' ||
    err?.name === 'NotFound'
  );
}

async function run() {
  const { dryRun, backupDir, outDir } = parseArgs(process.argv.slice(2));
  const attachmentsFile = path.join(backupDir, 'ticket_attachments.json');

  if (!fs.existsSync(attachmentsFile)) {
    throw new Error(`Attachment metadata file not found: ${attachmentsFile}`);
  }

  const attachments = JSON.parse(fs.readFileSync(attachmentsFile, 'utf8'));
  if (!Array.isArray(attachments)) {
    throw new Error(`Invalid array payload in ${attachmentsFile}`);
  }

  const cfg = getS3Config();
  const client = getS3Client();

  if (!dryRun) {
    fs.mkdirSync(outDir, { recursive: true });
    for (const att of attachments) {
      const safeName = validateSafeFilename(att.filename);
      const destPath = resolveSafeOutputPath(outDir, safeName);
      if (fs.existsSync(destPath)) {
        throw new Error(`Refusing to overwrite existing local file: ${destPath}`);
      }
    }
  }

  const results = [];
  let missingCount = 0;
  let sizeMismatchCount = 0;
  let downloadedCount = 0;

  for (const att of attachments) {
    const safeName = validateSafeFilename(att.filename);
    const key = buildObjectKey(safeName);
    const expectedBytes = Number(att.sizeBytes || 0);

    if (dryRun) {
      try {
        const head = await client.send(
          new HeadObjectCommand({
            Bucket: cfg.bucket,
            Key: key,
          })
        );
        const contentLength = Number(head.ContentLength ?? -1);
        const sizeMatches = expectedBytes > 0 ? contentLength === expectedBytes : contentLength >= 0;
        if (!sizeMatches) sizeMismatchCount += 1;

        results.push({
          id: att.id,
          ticketId: att.ticketId,
          filename: safeName,
          key,
          status: sizeMatches ? 'OK' : 'SIZE_MISMATCH',
          expectedBytes,
          s3ContentLength: contentLength,
        });
      } catch (err) {
        if (isNotFoundError(err)) {
          missingCount += 1;
          results.push({
            id: att.id,
            ticketId: att.ticketId,
            filename: safeName,
            key,
            status: 'MISSING_IN_S3',
            expectedBytes,
          });
        } else {
          throw new Error(`Failed HeadObject for ${key}: ${err.message}`);
        }
      }
      continue;
    }

    const destPath = resolveSafeOutputPath(outDir, safeName);
    const tempPath = `${destPath}.tmp-${process.pid}`;

    try {
      const out = await client.send(
        new GetObjectCommand({
          Bucket: cfg.bucket,
          Key: key,
        })
      );

      const s3ContentLength = Number(out.ContentLength ?? -1);
      await pipeline(out.Body, fs.createWriteStream(tempPath, { flags: 'wx' }));

      const stat = fs.statSync(tempPath);
      const sizeMatches =
        (expectedBytes > 0 ? stat.size === expectedBytes : true) &&
        (s3ContentLength >= 0 ? stat.size === s3ContentLength : true);

      if (!sizeMatches) {
        fs.unlinkSync(tempPath);
        sizeMismatchCount += 1;
        results.push({
          id: att.id,
          ticketId: att.ticketId,
          filename: safeName,
          key,
          status: 'SIZE_MISMATCH',
          expectedBytes,
          s3ContentLength,
          downloadedBytes: stat.size,
        });
        continue;
      }

      fs.renameSync(tempPath, destPath);
      downloadedCount += 1;
      results.push({
        id: att.id,
        ticketId: att.ticketId,
        filename: safeName,
        key,
        status: 'DOWNLOADED',
        expectedBytes,
        s3ContentLength,
        downloadedBytes: stat.size,
        localPath: destPath,
      });
    } catch (err) {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
      if (isNotFoundError(err)) {
        missingCount += 1;
        results.push({
          id: att.id,
          ticketId: att.ticketId,
          filename: safeName,
          key,
          status: 'MISSING_IN_S3',
          expectedBytes,
        });
      } else {
        throw new Error(`Failed GetObject for ${key}: ${err.message}`);
      }
    }
  }

  const report = {
    mode: dryRun ? 'DRY_RUN' : 'EXPORT',
    bucket: cfg.bucket,
    prefix: cfg.prefix,
    backupDir,
    outDir: dryRun ? null : outDir,
    totalMetadata: attachments.length,
    downloadedCount,
    missingCount,
    sizeMismatchCount,
    results,
  };

  console.log('=== S3 ATTACHMENT EXPORT REPORT ===');
  console.log(JSON.stringify(report, null, 2));

  if (missingCount > 0 || sizeMismatchCount > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error('S3 attachment export failed:', err.message);
  process.exit(1);
});
