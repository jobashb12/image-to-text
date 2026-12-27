// The version that is live now. Open tabs compare it with the one they started with.
export const dynamic = 'force-static';

export function GET() {
  return new Response(process.env.NEXT_PUBLIC_VERSION);
}
