import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDocs,
  getDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  query,
  orderBy,
} from 'firebase/firestore';

// Your web app's Firebase configuration
export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '',
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || '',
};

// Initialize Firebase safely (avoiding re-initialization in Next.js hot reload)
export const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

// Initialize Firestore
export const db = getFirestore(firebaseApp);

export interface FirestoreProduct {
  id: string;
  title: string;
  slug: string;
  sku: string;
  price: number;
  originalPrice: number;
  showFullPrice?: boolean;
  stock: number;
  conditionGrade: string;
  brandName?: string;
  brandId?: string;
  categoryName?: string;
  categoryId?: string;
  processor: string;
  processorModel?: string | null;
  processorGen?: string | null;
  ramGb: number;
  ramType?: string | null;
  storageGb: number;
  storageType?: string | null;
  screenSize?: string | null;
  graphicsCard?: string | null;
  os?: string | null;
  batteryHealth?: string | null;
  batteryBackupHours?: string | null;
  warrantyMonths: number;
  description?: string | null;
  featured: boolean;
  bestSeller: boolean;
  isDealOfTheDay: boolean;
  active: boolean;
  images: Array<{ url: string; isPrimary?: boolean; displayOrder?: number }>;
  primaryImageUrl?: string;
  updatedAt?: unknown;
  createdAt?: unknown;
}

/**
 * Upsert a product into Firestore `products` collection
 */
export async function syncProductToFirestore(product: any): Promise<void> {
  try {
    const docRef = doc(db, 'products', product.id);

    const imagesList = Array.isArray(product.images)
      ? product.images.map((img: any) => (typeof img === 'string' ? { url: img } : { url: img.url, isPrimary: img.isPrimary }))
      : product.imageUrl
      ? [{ url: product.imageUrl, isPrimary: true }]
      : [];

    const primaryImg = imagesList[0]?.url || product.imageUrl || '';

    const firestoreData: Record<string, any> = {
      id: product.id,
      title: product.title,
      slug: product.slug,
      sku: product.sku,
      price: Number(product.price),
      originalPrice: Number(product.originalPrice || product.price),
      showFullPrice: Boolean(product.showFullPrice),
      stock: Number(product.stock !== undefined ? product.stock : 1),
      conditionGrade: product.conditionGrade || 'EXCELLENT',
      brandId: product.brandId || '',
      brandName: product.brand?.name || product.brandName || '',
      categoryId: product.categoryId || '',
      categoryName: product.category?.name || product.categoryName || '',
      series: product.series || '',
      processor: product.processor || '',
      processorModel: product.processorModel || '',
      processorGen: product.processorGen || '',
      ramGb: Number(product.ramGb || 16),
      ramType: product.ramType || 'DDR4',
      storageGb: Number(product.storageGb || 512),
      storageType: product.storageType || 'SSD',
      screenSize: product.screenSize || '',
      displayResolution: product.displayResolution || '',
      graphicsCard: product.graphicsCard || '',
      os: product.os || 'Windows 11 Pro',
      batteryHealth: product.batteryHealth || '',
      batteryBackupHours: product.batteryBackupHours || '',
      warrantyMonths: Number(product.warrantyMonths || 12),
      includedAccessories: product.includedAccessories || '',
      weightKg: product.weightKg || '1.4 kg',
      useCase: product.useCase || '',
      description: product.description || '',
      featured: Boolean(product.featured),
      bestSeller: Boolean(product.bestSeller),
      isDealOfTheDay: Boolean(product.isDealOfTheDay),
      isNewArrival: Boolean(product.isNewArrival),
      active: product.active !== undefined ? Boolean(product.active) : true,
      images: imagesList,
      primaryImageUrl: primaryImg,
      updatedAt: serverTimestamp(),
    };

    await setDoc(docRef, firestoreData, { merge: true });
    console.log(`[Firestore] Product synced successfully: ${product.id} (${product.title})`);
  } catch (error) {
    console.error(`[Firestore Error] Failed to sync product ${product?.id} to Firestore:`, error);
  }
}

/**
 * Update product fields in Firestore
 */
export async function updateProductInFirestore(productId: string, partialData: Record<string, any>): Promise<void> {
  try {
    const docRef = doc(db, 'products', productId);
    await updateDoc(docRef, {
      ...partialData,
      updatedAt: serverTimestamp(),
    });
    console.log(`[Firestore] Product updated successfully: ${productId}`);
  } catch (error) {
    console.error(`[Firestore Error] Failed to update product ${productId}:`, error);
  }
}

/**
 * Delete a product from Firestore
 */
/**
 * Delete a product from Firestore and record a permanent tombstone
 */
export async function deleteProductFromFirestore(productId: string): Promise<void> {
  if (!productId) return;

  // 1. Delete from Firestore products collection using SDK
  try {
    const docRef = doc(db, 'products', productId);
    await deleteDoc(docRef);
    console.log(`[Firestore SDK] Deleted product doc ${productId}`);
  } catch (sdkErr) {
    console.warn(`[Firestore SDK Notice] deleteDoc for product ${productId}:`, sdkErr);
  }

  // 2. Record permanent tombstone in deleted_products so it NEVER resurrects across git pushes
  try {
    const tombstoneRef = doc(db, 'deleted_products', productId);
    await setDoc(tombstoneRef, {
      id: productId,
      deletedAt: serverTimestamp(),
    });
    console.log(`[Firestore Tombstone] Recorded deleted product ${productId}`);
  } catch (tombErr) {
    console.warn(`[Firestore Tombstone Notice]:`, tombErr);
  }
}

/**
 * Get all products from Firestore
 */
export async function getProductsFromFirestore(): Promise<any[]> {
  try {
    const productsRef = collection(db, 'products');
    const snapshot = await getDocs(productsRef);
    return snapshot.docs.map((docSnap: any) => ({
      id: docSnap.id,
      ...docSnap.data(),
    }));
  } catch (error) {
    console.error('[Firestore Error] Failed to fetch products:', error);
    return [];
  }
}

/**
 * Upsert an order into Firestore `orders` collection
 */
export async function syncOrderToFirestore(order: any): Promise<void> {
  try {
    const docRef = doc(db, 'orders', order.id);
    const firestoreOrder = {
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.guestName || '',
      customerEmail: order.guestEmail || '',
      customerPhone: order.guestPhone || '',
      shippingAddress: order.shippingAddress || '',
      status: order.status || 'CONFIRMED',
      paymentStatus: order.paymentStatus || 'PENDING',
      paymentMethod: order.paymentMethod || 'CASH_ON_DELIVERY',
      subtotal: Number(order.subtotal || 0),
      discountAmount: Number(order.discountAmount || 0),
      totalAmount: Number(order.totalAmount || 0),
      customerNotes: order.customerNotes || '',
      items: Array.isArray(order.items)
        ? order.items.map((it: any) => ({
            title: it.title,
            quantity: Number(it.quantity || 1),
            price: Number(it.price || 0),
            specsSnapshot: it.specsSnapshot || '',
            brandName: it.brandName || '',
          }))
        : [],
      updatedAt: serverTimestamp(),
      createdAt: order.createdAt ? new Date(order.createdAt).toISOString() : new Date().toISOString(),
    };

    await setDoc(docRef, firestoreOrder, { merge: true });
    console.log(`[Firestore] Order synced successfully: #${order.orderNumber} (${order.id})`);
  } catch (error) {
    console.error(`[Firestore Error] Failed to sync order #${order?.orderNumber} to Firestore:`, error);
  }
}

/**
 * Delete an order from Firestore
 */
export async function deleteOrderFromFirestore(orderId: string): Promise<void> {
  if (!orderId) return;
  try {
    const docRef = doc(db, 'orders', orderId);
    await deleteDoc(docRef);
    console.log(`[Firestore SDK] Deleted order doc ${orderId}`);
  } catch (sdkErr) {
    console.warn(`[Firestore SDK Notice] deleteDoc for order ${orderId}:`, sdkErr);
    try {
      const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'lappy-square';
      await fetch(
        `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/orders/${encodeURIComponent(orderId)}`,
        { method: 'DELETE' }
      );
    } catch {}
  }
}

/**
 * Delete an enquiry from Firestore
 */
export async function deleteEnquiryFromFirestore(enquiryId: string): Promise<void> {
  if (!enquiryId) return;
  try {
    const docRef = doc(db, 'enquiries', enquiryId);
    await deleteDoc(docRef);
    console.log(`[Firestore SDK] Successfully deleted enquiry doc ${enquiryId}`);
  } catch (sdkErr) {
    console.warn(`[Firestore SDK Notice] deleteDoc for enquiry ${enquiryId}:`, sdkErr);
    try {
      const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'lappy-square';
      await fetch(
        `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/enquiries/${encodeURIComponent(enquiryId)}`,
        { method: 'DELETE' }
      );
    } catch {}
  }
}

/**
 * Generic helper to upsert a document into Firestore without boilerplate
 */
async function syncDocToFirestore(
  collectionName: string,
  docId: string,
  payload: Record<string, any>
): Promise<void> {
  if (!docId) return;
  try {
    const docRef = doc(db, collectionName, docId);
    await setDoc(
      docRef,
      {
        ...payload,
        id: docId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    console.error(`[Firestore Error] Failed to sync ${collectionName}/${docId}:`, error);
  }
}

/**
 * Generic helper to delete a document and write a tombstone so it never resurrects across git pushes
 */
async function deleteDocWithTombstone(
  collectionName: string,
  tombstoneCollection: string,
  docId: string
): Promise<void> {
  if (!docId) return;
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch (err) {
    console.warn(`[Firestore Notice] deleteDoc ${collectionName}/${docId}:`, err);
  }
  try {
    await setDoc(doc(db, tombstoneCollection, docId), {
      id: docId,
      deletedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn(`[Firestore Notice] tombstone ${tombstoneCollection}/${docId}:`, err);
  }
}

export async function syncBlogToFirestore(blog: any): Promise<void> {
  await syncDocToFirestore('blogs', blog.id, {
    title: blog.title || '',
    slug: blog.slug || '',
    excerpt: blog.excerpt || '',
    content: blog.content || '',
    coverImage: blog.coverImage || '',
    author: blog.author || 'Lappy Square Tech Team',
    category: blog.category || 'Buying Guide',
    published: blog.published !== undefined ? Boolean(blog.published) : true,
    metaTitle: blog.metaTitle || '',
    metaDescription: blog.metaDescription || '',
    createdAt: blog.createdAt ? new Date(blog.createdAt).toISOString() : new Date().toISOString(),
  });
}

export async function deleteBlogFromFirestore(blogId: string): Promise<void> {
  await deleteDocWithTombstone('blogs', 'deleted_blogs', blogId);
}

export async function syncBannerToFirestore(banner: any): Promise<void> {
  await syncDocToFirestore('banners', banner.id, {
    title: banner.title || '',
    subtitle: banner.subtitle || '',
    imageUrl: banner.imageUrl || '',
    linkUrl: banner.linkUrl || '/shop',
    badgeText: banner.badgeText || '',
    ctaText: banner.ctaText || 'Shop Now',
    sectionKey: banner.sectionKey || 'HERO',
    active: banner.active !== undefined ? Boolean(banner.active) : true,
    displayOrder: Number(banner.displayOrder || 0),
    createdAt: banner.createdAt ? new Date(banner.createdAt).toISOString() : new Date().toISOString(),
  });
}

export async function deleteBannerFromFirestore(bannerId: string): Promise<void> {
  await deleteDocWithTombstone('banners', 'deleted_banners', bannerId);
}

export async function syncReviewToFirestore(review: any): Promise<void> {
  await syncDocToFirestore('reviews', review.id, {
    productId: review.productId || '',
    userId: review.userId || '',
    userName: review.userName || 'Verified Buyer',
    userEmail: review.userEmail || '',
    rating: Number(review.rating || 5),
    title: review.title || '',
    comment: review.comment || '',
    isVerifiedPurchase: review.isVerifiedPurchase !== undefined ? Boolean(review.isVerifiedPurchase) : true,
    isApproved: review.isApproved !== undefined ? Boolean(review.isApproved) : true,
    createdAt: review.createdAt ? new Date(review.createdAt).toISOString() : new Date().toISOString(),
  });
}

export async function deleteReviewFromFirestore(reviewId: string): Promise<void> {
  await deleteDocWithTombstone('reviews', 'deleted_reviews', reviewId);
}

export async function syncVideoReviewToFirestore(vr: any): Promise<void> {
  await syncDocToFirestore('video_reviews', vr.id, {
    title: vr.title || '',
    customerName: vr.customerName || '',
    videoUrl: vr.videoUrl || '',
    thumbnailUrl: vr.thumbnailUrl || '',
    laptopModel: vr.laptopModel || '',
    rating: Number(vr.rating || 5),
    featured: vr.featured !== undefined ? Boolean(vr.featured) : true,
    displayOrder: Number(vr.displayOrder || 0),
    createdAt: vr.createdAt ? new Date(vr.createdAt).toISOString() : new Date().toISOString(),
  });
}

export async function deleteVideoReviewFromFirestore(vrId: string): Promise<void> {
  await deleteDocWithTombstone('video_reviews', 'deleted_video_reviews', vrId);
}

export async function syncWebsiteSettingToFirestore(setting: any): Promise<void> {
  await syncDocToFirestore('website_settings', 'global', {
    dbId: setting.id || '',
    siteName: setting.siteName || 'Lappy Square',
    tagline: setting.tagline || '',
    logoUrl: setting.logoUrl || '',
    brandAccent: setting.brandAccent || '#0F172A',
    supportEmail: setting.supportEmail || '',
    supportPhone: setting.supportPhone || '',
    supportAddress: setting.supportAddress || '',
    announcementText: setting.announcementText || '',
    announcementActive: Boolean(setting.announcementActive),
    freeShippingThreshold: Number(setting.freeShippingThreshold || 0),
    defaultShippingCost: Number(setting.defaultShippingCost || 0),
    taxPercentage: Number(setting.taxPercentage || 0),
    returnWindowDays: Number(setting.returnWindowDays || 7),
    warrantyText: setting.warrantyText || '',
    metaTitle: setting.metaTitle || '',
    metaDescription: setting.metaDescription || '',
    instagramUrl: setting.instagramUrl || '',
    facebookUrl: setting.facebookUrl || '',
    youtubeUrl: setting.youtubeUrl || '',
    linkedinUrl: setting.linkedinUrl || '',
    twitterUrl: setting.twitterUrl || '',
    whatsappNumber: setting.whatsappNumber || '',
    googleSiteVerification: setting.googleSiteVerification || '',
    googleAnalyticsId: setting.googleAnalyticsId || '',
    aboutContent: setting.aboutContent || '',
  });
}

export async function syncBrandSeriesToFirestore(series: any): Promise<void> {
  await syncDocToFirestore('brand_series', series.id, {
    brandId: series.brandId || '',
    brandName: series.brand?.name || series.brandName || '',
    name: series.name || '',
    slug: series.slug || '',
    displayOrder: Number(series.displayOrder || 0),
    active: series.active !== undefined ? Boolean(series.active) : true,
  });
}

export async function deleteBrandSeriesFromFirestore(seriesId: string): Promise<void> {
  await deleteDocWithTombstone('brand_series', 'deleted_brand_series', seriesId);
}



