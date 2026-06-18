import type { WalrusUploadInput, WalrusUploadResult } from "@suitrustpay/shared";

const defaultPublisherUrl = "https://publisher.walrus-testnet.walrus.space";
const defaultAggregatorUrl = "https://aggregator.walrus-testnet.walrus.space";

export async function uploadEvidenceToWalrus(input: WalrusUploadInput): Promise<WalrusUploadResult> {
  const publisherUrl = trimTrailingSlash(process.env.WALRUS_PUBLISHER_URL ?? defaultPublisherUrl);
  const aggregatorUrl = trimTrailingSlash(process.env.WALRUS_AGGREGATOR_URL ?? defaultAggregatorUrl);
  const bytes = new TextEncoder().encode(input.content);
  const contentHash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  const url = new URL(`${publisherUrl}/v1/blobs`);
  url.searchParams.set("epochs", String(input.epochs));

  const response = await fetch(url, {
    method: "PUT",
    headers: {
      "content-type": input.contentType,
      "x-suitrustpay-file-name": input.fileName,
    },
    body: bytes,
  });
  const raw = await response.json();
  if (!response.ok) {
    throw new Error(raw?.message ?? raw?.error ?? `Walrus publisher failed with ${response.status}`);
  }

  const stored = normalizeWalrusResponse(raw);
  return {
    blobId: stored.blobId,
    blobObjectId: stored.blobObjectId,
    endEpoch: stored.endEpoch,
    cost: stored.cost,
    contentHash,
    size: bytes.byteLength,
    publisherUrl,
    aggregatorUrl,
    readUrl: `${aggregatorUrl}/v1/blobs/${stored.blobId}`,
    raw,
  };
}

function normalizeWalrusResponse(raw: unknown): {
  blobId: string;
  blobObjectId?: string;
  endEpoch?: number;
  cost: string;
} {
  const payload = raw as {
    newlyCreated?: {
      blobObject?: {
        id?: string;
        blobId?: string;
        storage?: { endEpoch?: number };
      };
      cost?: number | string;
    };
    alreadyCertified?: {
      blobId?: string;
      endEpoch?: number;
    };
  };

  if (payload.newlyCreated?.blobObject?.blobId) {
    return {
      blobId: payload.newlyCreated.blobObject.blobId,
      blobObjectId: payload.newlyCreated.blobObject.id,
      endEpoch: payload.newlyCreated.blobObject.storage?.endEpoch,
      cost: String(payload.newlyCreated.cost ?? "0"),
    };
  }

  if (payload.alreadyCertified?.blobId) {
    return {
      blobId: payload.alreadyCertified.blobId,
      endEpoch: payload.alreadyCertified.endEpoch,
      cost: "0",
    };
  }

  throw new Error("Walrus publisher response did not include a blob id");
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}
