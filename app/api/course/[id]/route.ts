import { NextRequest, NextResponse } from 'next/server';
import { getCourse } from '@/lib/store';

/** The data of a course page that a visitor made. The shared page at /race/<id> loads it. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^u-[a-f0-9]{10}$/.test(id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const course = await getCourse(id);
  if (!course) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json(course, { headers: { 'Cache-Control': 'public, max-age=300' } });
}
