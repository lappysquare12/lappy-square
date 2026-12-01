import prisma from './prisma';

interface FirestoreField {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  mapValue?: { fields: Record<string, FirestoreField> };
  arrayValue?: { values?: FirestoreField[] };
}

interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreField>;
}

let lastProductSyncTime = 0;
let pendingProductSync: Promise<void> | null = null;

let lastEnquirySyncTime = 0;
let pendingEnquirySync: Promise<void> | null = null;

const SYNC_INTERVAL_MS = 10000; // 10 seconds throttle

async function fetchAllFirestoreCollection(
  projectId: string,
  collectionName: string,
  signal: AbortSignal
): Promise<FirestoreDoc[] | null> {
  const allDocs: FirestoreDoc[] = [];
  let pageToken = '';

  do {
    const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionName}?pageSize=300`;
    const url = pageToken ? `${base}&pageToken=${encodeURIComponent(pageToken)}` : base;

    const res = await fetch(url, { cache: 'no-store', signal }).catch(() => null);
    if (!res || !res.ok) {
      return allDocs.length > 0 ? allDocs : null;
    }

    const data = await res.json().catch(() => null);
    if (!data) break;

    if (Array.isArray(data.documents)) {
      allDocs.push(...data.documents);
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return allDocs;
}

function getNumField(field: FirestoreField | undefined, fallback: number): number {
  if (!field) return fallback;
  if (field.integerValue !== undefined) return Number(field.integerValue);
  if (field.doubleValue !== undefined) return Number(field.doubleValue);
  return fallback;
}

export async function ensureFirestoreProductsSynced(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastProductSyncTime < SYNC_INTERVAL_MS) {
    return;
  }
  if (pendingProductSync) {
    return pendingProductSync;
  }

  lastProductSyncTime = now;
  pendingProductSync = runProductSync().finally(() => {
    pendingProductSync = null;
  });

  return pendingProductSync;
}

async function runProductSync(): Promise<void> {
  try {
    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'lappy-square';
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    // Fetch ALL products and tombstones across all Firestore pages
    const [docs, tombstoneDocs] = await Promise.all([
      fetchAllFirestoreCollection(projectId, 'products', controller.signal),
      fetchAllFirestoreCollection(projectId, 'deleted_products', controller.signal),
    ]);

    clearTimeout(timeoutId);
    if (!docs) {
      // Allow quick retry if network/timeout failed
      lastProductSyncTime = Date.now() - SYNC_INTERVAL_MS + 2000;
      return;
    }

    // Build complete tombstone set
    const tombstoneIds = new Set<string>();
    if (tombstoneDocs) {
      for (const tDoc of tombstoneDocs) {
        const tId = tDoc.fields?.id?.stringValue || tDoc.name.split('/').pop();
        if (tId) tombstoneIds.add(tId);
      }
    }

    // Purge any resurrected tombstoned products from SQLite immediately
    if (tombstoneIds.size > 0) {
      await prisma.product
        .deleteMany({
          where: { id: { in: Array.from(tombstoneIds) } },
        })
        .catch(() => null);
    }

    // Load current SQLite products, brands, and categories once
    const [existingProducts, allBrands, allCategories] = await Promise.all([
      prisma.product.findMany({
        select: {
          id: true,
          slug: true,
          sku: true,
          updatedAt: true,
          images: {
            orderBy: { displayOrder: 'asc' },
            select: { url: true },
          },
        },
      }),
      prisma.brand.findMany(),
      prisma.category.findMany(),
    ]);

    const existingMap = new Map(existingProducts.map((p) => [p.id, p]));
    const usedSlugs = new Set(existingProducts.map((p) => p.slug));
    const usedSkus = new Set(existingProducts.map((p) => p.sku));

    const brandById = new Map(allBrands.map((b) => [b.id, b]));
    const brandByName = new Map(allBrands.map((b) => [b.name.toLowerCase(), b]));
    const defaultBrand = allBrands[0];

    const catById = new Map(allCategories.map((c) => [c.id, c]));
    const catByName = new Map(allCategories.map((c) => [c.name.toLowerCase(), c]));
    const defaultCategory = allCategories[0];

    if (!defaultBrand || !defaultCategory) {
      lastProductSyncTime = Date.now();
      return;
    }

    for (const doc of docs) {
      const fields = doc.fields;
      if (!fields) continue;

      const id = fields.id?.stringValue || doc.name.split('/').pop();
      if (!id || tombstoneIds.has(id)) continue;

      const title = fields.title?.stringValue || 'Refurbished Laptop';
      const rawSlug = fields.slug?.stringValue || `laptop-${id.slice(-6)}`;
      const rawSku = fields.sku?.stringValue || `LS-${id.slice(-6).toUpperCase()}`;
      const price = getNumField(fields.price, 0);
      const originalPrice = getNumField(fields.originalPrice, price);
      const stock = getNumField(fields.stock, 1);
      const conditionGrade = fields.conditionGrade?.stringValue || 'EXCELLENT';
      const series = fields.series?.stringValue || '';
      const processor = fields.processor?.stringValue || 'Intel Core i5';
      const processorModel = fields.processorModel?.stringValue || `${processor} OEM`;
      const processorGen = fields.processorGen?.stringValue || null;
      const ramGb = getNumField(fields.ramGb, 16);
      const ramType = fields.ramType?.stringValue || 'DDR4';
      const storageGb = getNumField(fields.storageGb, 512);
      const storageType = fields.storageType?.stringValue || 'SSD';
      const screenSize = fields.screenSize?.stringValue || '14.0" FHD';
      const displayResolution = fields.displayResolution?.stringValue || null;
      const graphicsCard = fields.graphicsCard?.stringValue || 'Integrated Graphics';
      const os = fields.os?.stringValue || 'Windows 11 Pro';
      const batteryHealth = fields.batteryHealth?.stringValue || '90%+ Certified Health';
      const batteryBackupHours = fields.batteryBackupHours?.stringValue || '4-6 Hours';
      const warrantyMonths = getNumField(fields.warrantyMonths, 12);
      const includedAccessories =
        fields.includedAccessories?.stringValue ||
        'Original Charger, Power Cable, Lappy Square Laptop Bag, Warranty Card';
      const weightKg = fields.weightKg?.stringValue || '1.4 kg';
      const useCase = fields.useCase?.stringValue || 'Business & Everyday, Programming, Students';
      const description = fields.description?.stringValue || null;
      const featured = Boolean(fields.featured?.booleanValue);
      const bestSeller = Boolean(fields.bestSeller?.booleanValue);
      const isDealOfTheDay = Boolean(fields.isDealOfTheDay?.booleanValue);
      const isNewArrival = Boolean(fields.isNewArrival?.booleanValue);
      const active = fields.active?.booleanValue !== undefined ? fields.active.booleanValue : true;
      const fsUpdatedAt = fields.updatedAt?.timestampValue ? new Date(fields.updatedAt.timestampValue) : null;

      let imageUrls: string[] = [];
      if (fields.images?.arrayValue?.values) {
        imageUrls = fields.images.arrayValue.values
          .map((v) => v.mapValue?.fields?.url?.stringValue || v.stringValue || '')
          .filter(Boolean);
      }
      if (imageUrls.length === 0 && fields.primaryImageUrl?.stringValue) {
        imageUrls = [fields.primaryImageUrl.stringValue];
      }
      if (imageUrls.length === 0) {
        imageUrls = [
          'https://images.unsplash.com/photo-1588872657578-7efd1f1555ed?auto=format&fit=crop&w=1000&q=80',
        ];
      }

      const brandIdVal = fields.brandId?.stringValue || '';
      const brandNameVal = (fields.brandName?.stringValue || '').toLowerCase();
      const brand = brandById.get(brandIdVal) || brandByName.get(brandNameVal) || defaultBrand;

      const catIdVal = fields.categoryId?.stringValue || '';
      const catNameVal = (fields.categoryName?.stringValue || '').toLowerCase();
      const category = catById.get(catIdVal) || catByName.get(catNameVal) || defaultCategory;

      const existing = existingMap.get(id);

      if (!existing) {
        let uniqueSlug = rawSlug;
        let slugCounter = 1;
        while (usedSlugs.has(uniqueSlug)) {
          uniqueSlug = `${rawSlug}-${slugCounter++}`;
        }
        usedSlugs.add(uniqueSlug);

        let uniqueSku = rawSku;
        let skuCounter = 1;
        while (usedSkus.has(uniqueSku)) {
          uniqueSku = `${rawSku}-${skuCounter++}`;
        }
        usedSkus.add(uniqueSku);

        await prisma.product.create({
          data: {
            id,
            title,
            slug: uniqueSlug,
            sku: uniqueSku,
            series: series || null,
            brandId: brand.id,
            categoryId: category.id,
            price,
            originalPrice,
            stock,
            conditionGrade: conditionGrade as any,
            processor,
            processorModel,
            processorGen,
            ramGb,
            ramType,
            storageGb,
            storageType,
            screenSize,
            displayResolution,
            graphicsCard,
            os,
            batteryHealth,
            batteryBackupHours,
            warrantyMonths,
            includedAccessories,
            weightKg,
            useCase,
            description,
            featured,
            bestSeller,
            isDealOfTheDay,
            isNewArrival,
            active,
            ...(fsUpdatedAt ? { updatedAt: fsUpdatedAt } : {}),
            images: {
              create: imageUrls.map((url, idx) => ({
                url,
                isPrimary: idx === 0,
                displayOrder: idx,
              })),
            },
          },
        });
      } else if (fsUpdatedAt && fsUpdatedAt.getTime() > existing.updatedAt.getTime() + 1000) {
        // Sync updates made on live site (price, stock, images, white-BG, active, etc.)
        await prisma.product.update({
          where: { id },
          data: {
            title,
            series: series || null,
            brandId: brand.id,
            categoryId: category.id,
            price,
            originalPrice,
            stock,
            conditionGrade: conditionGrade as any,
            processor,
            processorModel,
            processorGen,
            ramGb,
            ramType,
            storageGb,
            storageType,
            screenSize,
            displayResolution,
            graphicsCard,
            os,
            batteryHealth,
            batteryBackupHours,
            warrantyMonths,
            includedAccessories,
            weightKg,
            useCase,
            description,
            featured,
            bestSeller,
            isDealOfTheDay,
            isNewArrival,
            active,
            updatedAt: fsUpdatedAt,
          },
        });

        const existingUrls = existing.images.map((i) => i.url);
        const imagesChanged =
          existingUrls.length !== imageUrls.length ||
          existingUrls.some((u, idx) => u !== imageUrls[idx]);

        if (imagesChanged) {
          await prisma.productImage.deleteMany({ where: { productId: id } });
          await prisma.productImage.createMany({
            data: imageUrls.map((url, idx) => ({
              productId: id,
              url,
              isPrimary: idx === 0,
              displayOrder: idx,
            })),
          });
        }
      }
    }

    lastProductSyncTime = Date.now();
  } catch (err: unknown) {
    lastProductSyncTime = Date.now() - SYNC_INTERVAL_MS + 2000;
    if (process.env.NODE_ENV === 'development') {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Firestore Sync (offline/timeout)]: Using local database (${msg})`);
    }
  }
}

export async function ensureFirestoreEnquiriesSynced(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastEnquirySyncTime < SYNC_INTERVAL_MS) {
    return;
  }
  if (pendingEnquirySync) {
    return pendingEnquirySync;
  }

  lastEnquirySyncTime = now;
  pendingEnquirySync = runEnquirySync().finally(() => {
    pendingEnquirySync = null;
  });

  return pendingEnquirySync;
}

async function runEnquirySync(): Promise<void> {
  try {
    const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'lappy-square';
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const docs = await fetchAllFirestoreCollection(projectId, 'enquiries', controller.signal);
    clearTimeout(timeoutId);
    if (!docs) {
      lastEnquirySyncTime = Date.now() - SYNC_INTERVAL_MS + 2000;
      return;
    }

    const existingEnquiries = await prisma.contactEnquiry.findMany({
      select: { id: true, status: true },
    });
    const existingMap = new Map(existingEnquiries.map((e) => [e.id, e]));

    for (const docItem of docs) {
      const fields = docItem.fields;
      if (!fields) continue;

      const id = fields.id?.stringValue || docItem.name.split('/').pop();
      if (!id) continue;

      const fsStatus = (fields.status?.stringValue as any) || 'NEW';
      const existing = existingMap.get(id);

      if (!existing) {
        await prisma.contactEnquiry.create({
          data: {
            id,
            name: fields.name?.stringValue || 'Customer',
            email: fields.email?.stringValue || 'customer@lappysquare.com',
            phone: fields.phone?.stringValue || '',
            city: fields.city?.stringValue || null,
            type: (fields.type?.stringValue as any) || 'SELL_LAPTOP',
            deviceDetails: fields.deviceDetails?.stringValue || null,
            message: fields.message?.stringValue || null,
            status: fsStatus,
            createdAt: fields.createdAt?.timestampValue
              ? new Date(fields.createdAt.timestampValue)
              : new Date(),
          },
        });
        existingMap.set(id, { id, status: fsStatus });
      } else if (fsStatus && existing.status !== fsStatus) {
        await prisma.contactEnquiry.update({
          where: { id },
          data: { status: fsStatus },
        });
      }
    }

    lastEnquirySyncTime = Date.now();
  } catch (err) {
    lastEnquirySyncTime = Date.now() - SYNC_INTERVAL_MS + 2000;
    console.warn('Firestore enquiries sync notice:', err);
  }
}
