import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

const LOCAL_UPLOAD_ROOT = path.join(process.cwd(), 'uploads');

@Injectable()
export class FileStorageService {
  private readonly logger = new Logger(FileStorageService.name);
  private readonly client: S3Client | null;
  private readonly bucket: string;

  constructor(private readonly configService: ConfigService) {
    const endpoint = this.configService.get<string>('storage.endpoint') || '';
    const region = this.configService.get<string>('storage.region') || 'nbg1';
    const bucket = this.configService.get<string>('storage.bucket') || '';
    const accessKey = this.configService.get<string>('storage.accessKey') || '';
    const secretKey = this.configService.get<string>('storage.secretKey') || '';
    const forcePathStyle = this.configService.get<boolean>('storage.forcePathStyle') !== false;

    this.bucket = bucket;
    if (endpoint && bucket && accessKey && secretKey) {
      this.client = new S3Client({
        endpoint,
        region,
        credentials: { accessKeyId: accessKey, secretAccessKey: secretKey },
        forcePathStyle,
      });
      this.logger.log(`Object storage enabled (bucket=${bucket})`);
    } else {
      this.client = null;
      this.logger.log('Object storage not configured — using local uploads/ disk');
    }
  }

  /** True when Hetzner/S3 credentials are configured. */
  isRemoteEnabled(): boolean {
    return this.client !== null;
  }

  /** Stable object key stored in DB `storage_path` for new uploads. */
  buildPortalObjectKey(tenantId: string, clientId: string, originalName: string): string {
    const ext = path.extname(originalName) || '';
    return `portal-files/${tenantId}/${clientId}/${crypto.randomUUID()}${ext}`;
  }

  /** Firm logo key for Settings → Firm details upload (S3 test path for agents). */
  buildFirmLogoKey(tenantId: string, originalName: string): string {
    const ext = path.extname(originalName) || '';
    return `firm-logos/${tenantId}/${crypto.randomUUID()}${ext}`;
  }

  async put(key: string, body: Buffer, contentType?: string): Promise<void> {
    if (this.client) {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: contentType || 'application/octet-stream',
        }),
      );
      return;
    }

    const localPath = this.localPathForKey(key);
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    fs.writeFileSync(localPath, body);
  }

  async getBuffer(storagePath: string): Promise<Buffer | null> {
    if (this.isLegacyLocalPath(storagePath)) {
      return fs.existsSync(storagePath) ? fs.readFileSync(storagePath) : null;
    }

    if (this.client) {
      try {
        const out = await this.client.send(
          new GetObjectCommand({ Bucket: this.bucket, Key: storagePath }),
        );
        if (!out.Body) return null;
        return Buffer.from(await out.Body.transformToByteArray());
      } catch (err) {
        this.logger.warn(`S3 get failed for ${storagePath}: ${String(err)}`);
        // Fall through to local in case of hybrid/migrate period
      }
    }

    const localPath = this.localPathForKey(storagePath);
    return fs.existsSync(localPath) ? fs.readFileSync(localPath) : null;
  }

  async exists(storagePath: string): Promise<boolean> {
    if (this.isLegacyLocalPath(storagePath)) {
      return fs.existsSync(storagePath);
    }

    if (this.client) {
      try {
        await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: storagePath }));
        return true;
      } catch {
        // try local fallback
      }
    }

    return fs.existsSync(this.localPathForKey(storagePath));
  }

  async delete(storagePath: string): Promise<void> {
    if (this.isLegacyLocalPath(storagePath)) {
      if (fs.existsSync(storagePath)) fs.unlinkSync(storagePath);
      return;
    }

    if (this.client) {
      try {
        await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storagePath }));
      } catch (err) {
        this.logger.warn(`S3 delete failed for ${storagePath}: ${String(err)}`);
      }
    }

    const localPath = this.localPathForKey(storagePath);
    if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
  }

  /** Remove all portal files for a client (object prefix + legacy disk folder). */
  async deleteClientPortalFiles(tenantId: string, clientId: string): Promise<void> {
    const prefix = `portal-files/${tenantId}/${clientId}/`;

    if (this.client) {
      try {
        let continuationToken: string | undefined;
        do {
          const listed = await this.client.send(
            new ListObjectsV2Command({
              Bucket: this.bucket,
              Prefix: prefix,
              ContinuationToken: continuationToken,
            }),
          );
          const keys = (listed.Contents ?? [])
            .map((o) => o.Key)
            .filter((k): k is string => Boolean(k));
          if (keys.length > 0) {
            await this.client.send(
              new DeleteObjectsCommand({
                Bucket: this.bucket,
                Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
              }),
            );
          }
          continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
        } while (continuationToken);
      } catch (err) {
        this.logger.warn(`S3 prefix delete failed for ${prefix}: ${String(err)}`);
      }
    }

    const keyDir = this.localPathForKey(prefix.replace(/\/$/, ''));
    if (fs.existsSync(keyDir)) {
      fs.rmSync(keyDir, { recursive: true, force: true });
    }

    // Legacy layout: uploads/portal-files/{clientId}/
    const legacyDir = path.join(LOCAL_UPLOAD_ROOT, 'portal-files', clientId);
    if (fs.existsSync(legacyDir)) {
      fs.rmSync(legacyDir, { recursive: true, force: true });
    }
  }

  private isLegacyLocalPath(storagePath: string): boolean {
    if (!storagePath) return false;
    if (path.isAbsolute(storagePath)) return true;
    if (storagePath.includes('\\')) return true;
    return false;
  }

  private localPathForKey(key: string): string {
    const safe = key.replace(/^[/\\]+/, '');
    return path.join(LOCAL_UPLOAD_ROOT, safe);
  }
}
