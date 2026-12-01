import React from 'react';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { ensureFirestoreEnquiriesSynced } from '@/lib/firestore-sync';
import EnquiriesAdminClient from './EnquiriesAdminClient';

export const revalidate = 0;
export const dynamic = 'force-dynamic';

export default async function AdminEnquiriesPage() {
  await requireAuth(['SUPER_ADMIN', 'ADMIN', 'CONTENT_MANAGER']);
  await ensureFirestoreEnquiriesSynced();

  const enquiries = await prisma.contactEnquiry.findMany({
    orderBy: { createdAt: 'desc' },
  });

  const serializedEnquiries = enquiries.map((e) => ({
    id: e.id,
    name: e.name,
    email: e.email,
    phone: e.phone,
    city: e.city,
    type: String(e.type),
    deviceDetails: e.deviceDetails,
    message: e.message,
    status: String(e.status),
    createdAt: e.createdAt.toISOString(),
  }));

  return <EnquiriesAdminClient initialEnquiries={serializedEnquiries} />;
}
