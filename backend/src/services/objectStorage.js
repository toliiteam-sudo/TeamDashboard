const fs = require('fs');
const path = require('path');
const {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} = require('@aws-sdk/client-s3');

const defaultUploadsDir = path.resolve(__dirname, '..', '..', 'uploads');
const uploadsDir =
  process.env.UPLOAD_DIR && process.env.UPLOAD_DIR.trim()
    ? path.resolve(process.env.UPLOAD_DIR.trim())
    : defaultUploadsDir;

const CONTENT_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.zip': 'application/zip',
};

let cachedClient = null;

function isS3Enabled() {
  if (process.env.STORAGE_PROVIDER === 'local') return false;
  if (process.env.STORAGE_PROVIDER === 's3') return true;
  return Boolean(
    process.env.S3_BUCKET &&
      process.env.S3_ENDPOINT &&
      process.env.S3_ACCESS_KEY_ID &&
      process.env.S3_SECRET_ACCESS_KEY
  );
}

function getS3Config() {
  const bucket = String(process.env.S3_BUCKET || '').trim();
  const endpoint = String(process.env.S3_ENDPOINT || '').trim();
  const region = String(process.env.S3_REGION || 'us-east-1').trim();
  const accessKeyId = String(process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const forcePathStyle = process.env.S3_FORCE_PATH_STYLE !== 'false';
  const rawPrefix = String(process.env.S3_KEY_PREFIX || 'uploads/').trim();
  const prefix = rawPrefix ? rawPrefix.replace(/^\/+/, '').replace(/\/?$/, '/') : '';

  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error(
      'S3 storage is enabled but S3_BUCKET, S3_ENDPOINT, S3_ACCESS_KEY_ID, or S3_SECRET_ACCESS_KEY is missing.'
    );
  }

  return {
    bucket,
    endpoint,
    region,
    accessKeyId,
    secretAccessKey,
    forcePathStyle,
    prefix,
  };
}

function getS3Client() {
  if (cachedClient) return cachedClient;
  const cfg = getS3Config();
  cachedClient = new S3Client({
    region: cfg.region,
    endpoint: cfg.endpoint,
    forcePathStyle: cfg.forcePathStyle,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
  return cachedClient;
}

function sanitizeFilename(originalName) {
  const base = path.basename(String(originalName || 'attachment'));
  const safeName = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${Date.now()}-${safeName}`;
}

function resolveSafeLocalPath(filename) {
  const safeName = path.basename(String(filename || ''));
  if (!safeName || safeName === '.' || safeName === '..') {
    return null;
  }
  const fullPath = path.resolve(uploadsDir, safeName);
  if (!fullPath.startsWith(uploadsDir + path.sep)) {
    return null;
  }
  return { safeName, fullPath };
}

function buildObjectKey(filename) {
  const safeName = path.basename(String(filename || ''));
  const { prefix } = getS3Config();
  return `${prefix}${safeName}`;
}

function inferContentType(filename, fallback = 'application/octet-stream') {
  const ext = path.extname(String(filename || '')).toLowerCase();
  return CONTENT_TYPES[ext] || fallback;
}

async function persistUploadedFiles(files) {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) return [];

  if (!isS3Enabled()) {
    return list.map((f) => ({
      filename: f.filename,
      originalName: f.originalname,
      fileType: (f.originalname.split('.').pop() || 'FILE').toUpperCase(),
      sizeBytes: f.size,
      url: `/uploads/${f.filename}`,
    }));
  }

  const client = getS3Client();
  const { bucket } = getS3Config();
  const persisted = [];

  try {
    for (const f of list) {
      const filename = f.filename || sanitizeFilename(f.originalname);
      const key = buildObjectKey(filename);
      const body = f.buffer || fs.readFileSync(f.path);
      const contentType = inferContentType(f.originalname, f.mimetype);

      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
        })
      );

      persisted.push({
        filename,
        originalName: f.originalname,
        fileType: (f.originalname.split('.').pop() || 'FILE').toUpperCase(),
        sizeBytes: f.size || body.length,
        url: `/uploads/${filename}`,
      });
    }
    return persisted;
  } catch (err) {
    await deleteStoredFiles(persisted).catch(() => {});
    throw err;
  }
}

async function deleteStoredFiles(files) {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) return;

  if (!isS3Enabled()) {
    for (const f of list) {
      const resolved = resolveSafeLocalPath(f.filename);
      if (resolved && fs.existsSync(resolved.fullPath)) {
        fs.unlinkSync(resolved.fullPath);
      }
    }
    return;
  }

  const client = getS3Client();
  const { bucket } = getS3Config();
  for (const f of list) {
    if (!f?.filename) continue;
    await client
      .send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: buildObjectKey(f.filename),
        })
      )
      .catch(() => {});
  }
}

async function openAttachmentStream(filename) {
  const safeName = path.basename(String(filename || ''));
  if (!safeName || safeName === '.' || safeName === '..') {
    return null;
  }

  if (!isS3Enabled()) {
    const resolved = resolveSafeLocalPath(safeName);
    if (!resolved || !fs.existsSync(resolved.fullPath)) {
      return null;
    }
    const stat = fs.statSync(resolved.fullPath);
    return {
      stream: fs.createReadStream(resolved.fullPath),
      contentType: inferContentType(resolved.safeName),
      contentLength: stat.size,
      safeName: resolved.safeName,
    };
  }

  const client = getS3Client();
  const { bucket } = getS3Config();
  try {
    const out = await client.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: buildObjectKey(safeName),
      })
    );
    return {
      stream: out.Body,
      contentType: out.ContentType || inferContentType(safeName),
      contentLength: out.ContentLength,
      safeName,
    };
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NoSuchKey' || err?.name === 'NotFound') {
      return null;
    }
    throw err;
  }
}

async function headAttachmentExists(filename) {
  const safeName = path.basename(String(filename || ''));
  if (!safeName || safeName === '.' || safeName === '..') {
    return false;
  }

  if (!isS3Enabled()) {
    const resolved = resolveSafeLocalPath(safeName);
    return Boolean(resolved && fs.existsSync(resolved.fullPath));
  }

  const client = getS3Client();
  const { bucket } = getS3Config();
  try {
    await client.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: buildObjectKey(safeName),
      })
    );
    return true;
  } catch (err) {
    if (err?.$metadata?.httpStatusCode === 404 || err?.name === 'NoSuchKey' || err?.name === 'NotFound') {
      return false;
    }
    throw err;
  }
}

module.exports = {
  uploadsDir,
  isS3Enabled,
  getS3Config,
  getS3Client,
  sanitizeFilename,
  resolveSafeLocalPath,
  buildObjectKey,
  inferContentType,
  persistUploadedFiles,
  deleteStoredFiles,
  openAttachmentStream,
  headAttachmentExists,
};
