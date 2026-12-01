import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { ensureFirestoreBrandSeriesSynced } from '@/lib/firestore-sync';

export async function GET() {
  try {
    await ensureFirestoreBrandSeriesSynced();
    const [brands, categories, brandSeries] = await Promise.all([
      prisma.brand.findMany({
        where: { active: true },
        select: { id: true, name: true, slug: true },
        orderBy: { name: 'asc' },
      }),
      prisma.category.findMany({
        where: { active: true },
        select: { id: true, name: true, slug: true },
        orderBy: { name: 'asc' },
      }),
      prisma.brandSeries.findMany({
        where: { active: true },
        select: { id: true, brandId: true, name: true, slug: true, displayOrder: true },
        orderBy: { displayOrder: 'asc' },
      }),
    ]);

    return NextResponse.json({ brands, categories, brandSeries });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to fetch meta';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
