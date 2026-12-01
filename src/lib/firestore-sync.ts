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
      const showFullPrice = Boolean(fields.showFullPrice?.booleanValue);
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
            showFullPrice,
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
            showFullPrice,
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

/**
 * Shared throttled sync runner with deduplication and retry cooldown on error
 */
function createThrottledSync(
  worker: () => Promise<boolean>,
  intervalMs = SYNC_INTERVAL_MS
): (force?: boolean) => Promise<void> {
  let lastSync = 0;
  let pending: Promise<void> | null = null;

  return async (force = false) => {
    const now = Date.now();
    if (!force && now - lastSync < intervalMs) return;
    if (pending) return pending;

    lastSync = now;
    pending = worker()
      .then((ok) => {
        lastSync = ok ? Date.now() : Date.now() - intervalMs + 2000;
      })
      .catch(() => {
        lastSync = Date.now() - intervalMs + 2000;
      })
      .finally(() => {
        pending = null;
      });

    return pending;
  };
}

async function fetchCollectionAndTombstones(
  collectionName: string,
  tombstoneCollection?: string
): Promise<{ docs: FirestoreDoc[]; tombstoneIds: Set<string> } | null> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'lappy-square';
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  const [docs, tombDocs] = await Promise.all([
    fetchAllFirestoreCollection(projectId, collectionName, controller.signal),
    tombstoneCollection
      ? fetchAllFirestoreCollection(projectId, tombstoneCollection, controller.signal)
      : Promise.resolve([] as FirestoreDoc[]),
  ]);

  clearTimeout(timeoutId);
  if (!docs) return null;

  const tombstoneIds = new Set<string>();
  if (tombDocs) {
    for (const t of tombDocs) {
      const id = t.fields?.id?.stringValue || t.name.split('/').pop();
      if (id) tombstoneIds.add(id);
    }
  }

  return { docs, tombstoneIds };
}

export const ensureFirestoreBlogsSynced = createThrottledSync(async () => {
  const result = await fetchCollectionAndTombstones('blogs', 'deleted_blogs');
  if (!result) return false;
  const { docs, tombstoneIds } = result;

  if (tombstoneIds.size > 0) {
    await prisma.blogPost
      .deleteMany({ where: { id: { in: Array.from(tombstoneIds) } } })
      .catch(() => null);
  }

  if (docs.length === 0) return true;

  const existing = await prisma.blogPost.findMany({
    select: { id: true, slug: true, updatedAt: true },
  });
  const existingMap = new Map(existing.map((b) => [b.id, b]));
  const usedSlugs = new Set(existing.map((b) => b.slug));

  for (const docItem of docs) {
    const f = docItem.fields;
    if (!f) continue;
    const id = f.id?.stringValue || docItem.name.split('/').pop();
    if (!id || tombstoneIds.has(id)) continue;

    const title = f.title?.stringValue || 'Blog Post';
    const rawSlug = f.slug?.stringValue || `blog-${id.slice(-6)}`;
    const excerpt = f.excerpt?.stringValue || '';
    const content = f.content?.stringValue || '';
    const coverImage =
      f.coverImage?.stringValue ||
      'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&q=80';
    const author = f.author?.stringValue || 'Lappy Square Tech Team';
    const category = f.category?.stringValue || 'Buying Guide';
    const published = f.published?.booleanValue !== undefined ? f.published.booleanValue : true;
    const metaTitle = f.metaTitle?.stringValue || null;
    const metaDescription = f.metaDescription?.stringValue || null;
    const fsUpdatedAt = f.updatedAt?.timestampValue ? new Date(f.updatedAt.timestampValue) : null;
    const fsCreatedAt = f.createdAt?.stringValue
      ? new Date(f.createdAt.stringValue)
      : f.createdAt?.timestampValue
      ? new Date(f.createdAt.timestampValue)
      : new Date();

    const local = existingMap.get(id);
    if (!local) {
      let uniqueSlug = rawSlug;
      let sc = 1;
      while (usedSlugs.has(uniqueSlug)) uniqueSlug = `${rawSlug}-${sc++}`;
      usedSlugs.add(uniqueSlug);

      await prisma.blogPost.create({
        data: {
          id,
          title,
          slug: uniqueSlug,
          excerpt,
          content,
          coverImage,
          author,
          category,
          published,
          metaTitle,
          metaDescription,
          createdAt: fsCreatedAt,
          ...(fsUpdatedAt ? { updatedAt: fsUpdatedAt } : {}),
        },
      });
    } else if (fsUpdatedAt && fsUpdatedAt.getTime() > local.updatedAt.getTime() + 1000) {
      await prisma.blogPost.update({
        where: { id },
        data: {
          title,
          excerpt,
          content,
          coverImage,
          author,
          category,
          published,
          metaTitle,
          metaDescription,
          updatedAt: fsUpdatedAt,
        },
      });
    }
  }
  return true;
});

export const ensureFirestoreBannersSynced = createThrottledSync(async () => {
  const result = await fetchCollectionAndTombstones('banners', 'deleted_banners');
  if (!result) return false;
  const { docs, tombstoneIds } = result;

  if (tombstoneIds.size > 0) {
    await prisma.banner
      .deleteMany({ where: { id: { in: Array.from(tombstoneIds) } } })
      .catch(() => null);
  }

  if (docs.length === 0) return true;

  const existing = await prisma.banner.findMany();
  const existingMap = new Map(existing.map((b) => [b.id, b]));

  for (const docItem of docs) {
    const f = docItem.fields;
    if (!f) continue;
    const id = f.id?.stringValue || docItem.name.split('/').pop();
    if (!id || tombstoneIds.has(id)) continue;

    const data = {
      title: f.title?.stringValue || 'Banner',
      subtitle: f.subtitle?.stringValue || null,
      imageUrl: f.imageUrl?.stringValue || '',
      linkUrl: f.linkUrl?.stringValue || '/shop',
      badgeText: f.badgeText?.stringValue || null,
      ctaText: f.ctaText?.stringValue || 'Shop Now',
      sectionKey: f.sectionKey?.stringValue || 'HERO',
      active: f.active?.booleanValue !== undefined ? f.active.booleanValue : true,
      displayOrder: getNumField(f.displayOrder, 0),
    };

    const local = existingMap.get(id);
    if (!local) {
      const createdAt = f.createdAt?.stringValue
        ? new Date(f.createdAt.stringValue)
        : f.createdAt?.timestampValue
        ? new Date(f.createdAt.timestampValue)
        : new Date();
      await prisma.banner.create({ data: { id, ...data, createdAt } });
    } else if (
      local.title !== data.title ||
      (local.subtitle || null) !== data.subtitle ||
      local.imageUrl !== data.imageUrl ||
      local.linkUrl !== data.linkUrl ||
      (local.badgeText || null) !== data.badgeText ||
      local.ctaText !== data.ctaText ||
      local.sectionKey !== data.sectionKey ||
      local.active !== data.active ||
      local.displayOrder !== data.displayOrder
    ) {
      await prisma.banner.update({ where: { id }, data });
    }
  }
  return true;
});

export const ensureFirestoreVideoReviewsSynced = createThrottledSync(async () => {
  const result = await fetchCollectionAndTombstones('video_reviews', 'deleted_video_reviews');
  if (!result) return false;
  const { docs, tombstoneIds } = result;

  if (tombstoneIds.size > 0) {
    await prisma.videoReview
      .deleteMany({ where: { id: { in: Array.from(tombstoneIds) } } })
      .catch(() => null);
  }

  if (docs.length === 0) return true;

  const existing = await prisma.videoReview.findMany();
  const existingMap = new Map(existing.map((v) => [v.id, v]));

  for (const docItem of docs) {
    const f = docItem.fields;
    if (!f) continue;
    const id = f.id?.stringValue || docItem.name.split('/').pop();
    if (!id || tombstoneIds.has(id)) continue;

    const data = {
      title: f.title?.stringValue || 'Customer Review',
      customerName: f.customerName?.stringValue || 'Customer',
      videoUrl: f.videoUrl?.stringValue || '',
      thumbnailUrl: f.thumbnailUrl?.stringValue || null,
      laptopModel: f.laptopModel?.stringValue || null,
      rating: getNumField(f.rating, 5),
      featured: f.featured?.booleanValue !== undefined ? f.featured.booleanValue : true,
      displayOrder: getNumField(f.displayOrder, 0),
    };

    const local = existingMap.get(id);
    if (!local) {
      const createdAt = f.createdAt?.stringValue
        ? new Date(f.createdAt.stringValue)
        : f.createdAt?.timestampValue
        ? new Date(f.createdAt.timestampValue)
        : new Date();
      await prisma.videoReview.create({ data: { id, ...data, createdAt } });
    } else if (
      local.title !== data.title ||
      local.customerName !== data.customerName ||
      local.videoUrl !== data.videoUrl ||
      (local.thumbnailUrl || null) !== data.thumbnailUrl ||
      (local.laptopModel || null) !== data.laptopModel ||
      local.rating !== data.rating ||
      local.featured !== data.featured ||
      local.displayOrder !== data.displayOrder
    ) {
      await prisma.videoReview.update({ where: { id }, data });
    }
  }
  return true;
});

export const ensureFirestoreReviewsSynced = createThrottledSync(async () => {
  // Ensure products exist first so Review.productId foreign key is valid
  await ensureFirestoreProductsSynced();

  const result = await fetchCollectionAndTombstones('reviews', 'deleted_reviews');
  if (!result) return false;
  const { docs, tombstoneIds } = result;

  const changedProductIds = new Set<string>();

  if (tombstoneIds.size > 0) {
    const toDelete = await prisma.review.findMany({
      where: { id: { in: Array.from(tombstoneIds) } },
      select: { productId: true },
    });
    toDelete.forEach((r) => changedProductIds.add(r.productId));
    await prisma.review
      .deleteMany({ where: { id: { in: Array.from(tombstoneIds) } } })
      .catch(() => null);
  }

  if (docs.length > 0) {
    const [existingReviews, existingProducts] = await Promise.all([
      prisma.review.findMany(),
      prisma.product.findMany({ select: { id: true } }),
    ]);
    const existingMap = new Map(existingReviews.map((r) => [r.id, r]));
    const productIds = new Set(existingProducts.map((p) => p.id));

    for (const docItem of docs) {
      const f = docItem.fields;
      if (!f) continue;
      const id = f.id?.stringValue || docItem.name.split('/').pop();
      if (!id || tombstoneIds.has(id)) continue;

      const productId = f.productId?.stringValue || '';
      if (!productId || !productIds.has(productId)) continue;

      const data = {
        productId,
        userId: f.userId?.stringValue || null,
        userName: f.userName?.stringValue || 'Verified Buyer',
        userEmail: f.userEmail?.stringValue || null,
        rating: getNumField(f.rating, 5),
        title: f.title?.stringValue || null,
        comment: f.comment?.stringValue || '',
        isVerifiedPurchase:
          f.isVerifiedPurchase?.booleanValue !== undefined ? f.isVerifiedPurchase.booleanValue : true,
        isApproved: f.isApproved?.booleanValue !== undefined ? f.isApproved.booleanValue : true,
      };

      const local = existingMap.get(id);
      if (!local) {
        const createdAt = f.createdAt?.stringValue
          ? new Date(f.createdAt.stringValue)
          : f.createdAt?.timestampValue
          ? new Date(f.createdAt.timestampValue)
          : new Date();
        await prisma.review.create({ data: { id, ...data, createdAt } });
        changedProductIds.add(productId);
      } else if (
        local.userName !== data.userName ||
        (local.userEmail || null) !== data.userEmail ||
        local.rating !== data.rating ||
        (local.title || null) !== data.title ||
        local.comment !== data.comment ||
        local.isVerifiedPurchase !== data.isVerifiedPurchase ||
        local.isApproved !== data.isApproved
      ) {
        await prisma.review.update({ where: { id }, data });
        changedProductIds.add(productId);
      }
    }
  }

  for (const pid of changedProductIds) {
    try {
      const approved = await prisma.review.findMany({
        where: { productId: pid, isApproved: true },
        select: { rating: true },
      });
      const count = approved.length;
      const avg =
        count > 0
          ? Number((approved.reduce((s, r) => s + r.rating, 0) / count).toFixed(1))
          : 5.0;
      await prisma.product.update({
        where: { id: pid },
        data: { rating: avg, reviewCount: count },
      });
    } catch {}
  }

  return true;
});

export const ensureFirestoreBrandSeriesSynced = createThrottledSync(async () => {
  const result = await fetchCollectionAndTombstones('brand_series', 'deleted_brand_series');
  if (!result) return false;
  const { docs, tombstoneIds } = result;

  if (tombstoneIds.size > 0) {
    await prisma.brandSeries
      .deleteMany({ where: { id: { in: Array.from(tombstoneIds) } } })
      .catch(() => null);
  }

  if (docs.length === 0) return true;

  const [existingSeries, allBrands] = await Promise.all([
    prisma.brandSeries.findMany(),
    prisma.brand.findMany(),
  ]);
  const existingMap = new Map(existingSeries.map((s) => [s.id, s]));
  const brandById = new Map(allBrands.map((b) => [b.id, b]));
  const brandByName = new Map(allBrands.map((b) => [b.name.toLowerCase(), b]));

  for (const docItem of docs) {
    const f = docItem.fields;
    if (!f) continue;
    const id = f.id?.stringValue || docItem.name.split('/').pop();
    if (!id || tombstoneIds.has(id)) continue;

    const brand =
      brandById.get(f.brandId?.stringValue || '') ||
      brandByName.get((f.brandName?.stringValue || '').toLowerCase());
    if (!brand) continue;

    const name = f.name?.stringValue || '';
    const slug = f.slug?.stringValue || name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const displayOrder = getNumField(f.displayOrder, 0);
    const active = f.active?.booleanValue !== undefined ? f.active.booleanValue : true;
    if (!name) continue;

    const local = existingMap.get(id);
    if (!local) {
      await prisma.brandSeries
        .create({
          data: { id, brandId: brand.id, name, slug, displayOrder, active },
        })
        .catch(() => null);
    } else if (
      local.brandId !== brand.id ||
      local.name !== name ||
      local.slug !== slug ||
      local.displayOrder !== displayOrder ||
      local.active !== active
    ) {
      await prisma.brandSeries
        .update({
          where: { id },
          data: { brandId: brand.id, name, slug, displayOrder, active },
        })
        .catch(() => null);
    }
  }
  return true;
});

export const ensureFirestoreSettingsSynced = createThrottledSync(async () => {
  const result = await fetchCollectionAndTombstones('website_settings');
  if (!result || result.docs.length === 0) return Boolean(result);

  // Pick global doc or first doc
  const docItem =
    result.docs.find((d) => d.name.endsWith('/global')) || result.docs[0];
  const f = docItem?.fields;
  if (!f) return true;

  const fsUpdatedAt = f.updatedAt?.timestampValue ? new Date(f.updatedAt.timestampValue) : null;
  const local = await prisma.websiteSetting.findFirst();

  const data = {
    siteName: f.siteName?.stringValue || 'Lappy Square',
    tagline: f.tagline?.stringValue || 'Certified Pre-Owned & Refurbished Laptops',
    logoUrl: f.logoUrl?.stringValue || '',
    brandAccent: f.brandAccent?.stringValue || '#0F172A',
    supportEmail: f.supportEmail?.stringValue || 'lappysquare@gmail.com',
    supportPhone: f.supportPhone?.stringValue || '+91 93769 88788',
    supportAddress: f.supportAddress?.stringValue || '',
    announcementText: f.announcementText?.stringValue || '',
    announcementActive:
      f.announcementActive?.booleanValue !== undefined ? f.announcementActive.booleanValue : true,
    freeShippingThreshold: getNumField(f.freeShippingThreshold, 0),
    defaultShippingCost: getNumField(f.defaultShippingCost, 0),
    taxPercentage: getNumField(f.taxPercentage, 18),
    returnWindowDays: getNumField(f.returnWindowDays, 7),
    warrantyText: f.warrantyText?.stringValue || '',
    metaTitle: f.metaTitle?.stringValue || '',
    metaDescription: f.metaDescription?.stringValue || '',
    instagramUrl: f.instagramUrl?.stringValue || '',
    facebookUrl: f.facebookUrl?.stringValue || '',
    youtubeUrl: f.youtubeUrl?.stringValue || '',
    linkedinUrl: f.linkedinUrl?.stringValue || '',
    twitterUrl: f.twitterUrl?.stringValue || '',
    whatsappNumber: f.whatsappNumber?.stringValue || '+91 93769 88788',
    googleSiteVerification: f.googleSiteVerification?.stringValue || '',
    googleAnalyticsId: f.googleAnalyticsId?.stringValue || '',
    aboutContent: f.aboutContent?.stringValue || '',
  };

  if (!local) {
    await prisma.websiteSetting.create({
      data: {
        ...data,
        ...(fsUpdatedAt ? { updatedAt: fsUpdatedAt } : {}),
      },
    });
  } else if (fsUpdatedAt && fsUpdatedAt.getTime() > local.updatedAt.getTime() + 1000) {
    await prisma.websiteSetting.update({
      where: { id: local.id },
      data: {
        ...data,
        updatedAt: fsUpdatedAt,
      },
    });
  }
  return true;
});

export async function ensureAllFirestoreDataSynced(force = false): Promise<void> {
  await Promise.all([
    ensureFirestoreProductsSynced(force),
    ensureFirestoreEnquiriesSynced(force),
    ensureFirestoreBlogsSynced(force),
    ensureFirestoreBannersSynced(force),
    ensureFirestoreVideoReviewsSynced(force),
    ensureFirestoreReviewsSynced(force),
    ensureFirestoreSettingsSynced(force),
    ensureFirestoreBrandSeriesSynced(force),
  ]);
}
