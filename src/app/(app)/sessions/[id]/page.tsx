'use client';
import { useParams } from 'next/navigation';
import { SessionView } from '@/components/sessions/SessionView';

export default function SessionPage() {
  const { id } = useParams<{ id: string }>();
  return <SessionView id={id} />;
}
