import { verifyAdminAuth } from '@/lib/auth-check';
import { paymentInbox } from '@/lib/payment-inbox';
export async function GET(req: Request) {
  if (!(await verifyAdminAuth(['requests'])).authorized) return new Response(null, { status: 403 });
  try {
    return Response.json(await paymentInbox(new URL(req.url).searchParams.get('unread') === '1'), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
