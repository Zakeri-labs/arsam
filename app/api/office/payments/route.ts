import { verifyAdminAuth } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { officeSearch } from '@/lib/office';
import { paymentInbox } from '@/lib/payment-inbox';
export async function GET(req: Request) {
  if (!(await verifyAdminAuth(['requests'])).authorized) return new Response(null, { status: 403 });
  try {
    const params=new URL(req.url).searchParams;
    if(params.get('unread')==='1'&&params.has('page')){
      const page=Number(params.get('page'));
      const filter=params.get('state')||'all';
      const search=officeSearch(params.get('q')||'');
      if(!Number.isSafeInteger(page)||page<1||page>100000||search.length>150||!['all','archive','queue','failed','unsupported'].includes(filter))return new Response(null,{status:400});
      const {data,error}=await supabase.rpc('office_media_page',{page_in:page,filter_in:filter,search_in:search});
      if(error)return new Response(null,{status:503});
      return Response.json(data,{headers:{'Cache-Control':'private, no-store'}});
    }
    return Response.json(await paymentInbox(new URL(req.url).searchParams.get('unread') === '1'), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
