import {caseFiles,describeFile} from '@/lib/case-files';
import { verifyAdminAuth } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { getBlacklistKeys, isBlacklisted } from '@/lib/blacklist';
import { MEDIA_BUCKET } from '@/lib/whatsapp';

export async function POST(request: Request) {
  const auth = await verifyAdminAuth(['requests']);
  const reply = (status: number) => new Response(null, { status });
  if (!auth.authorized || !auth.user) return reply(403);
  if (Number(request.headers.get('content-length')) > 4400000) return reply(413);
  const form = await request.formData().catch(() => null);
  const file = form?.get('file'),
    id = form?.get('id');
  if (typeof id !== 'string' || !(file instanceof File) || !file.size || file.size > 4 * 1024 * 1024)
    return reply(400);
  const { data } = await supabase.from('requests').select('phone').eq('id', id).maybeSingle();
  if (!data || isBlacklisted(await getBlacklistKeys({ strict: true }), data.phone)) return reply(404);
  const bytes = Buffer.from(await file.arrayBuffer());
  const ext =
    bytes.subarray(0, 5).toString() === '%PDF-'
      ? 'pdf'
      : bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'jpg'
        : bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          ? 'png'
          : null;
  if (!ext) return reply(415);
  const path = 'office/' + crypto.randomUUID() + '.' + ext;
  const store = supabase.storage.from(MEDIA_BUCKET);
  const contentType = { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' }[ext];
  const uploaded = await store.upload(path, bytes, { contentType, upsert: false });
  if (uploaded.error) return reply(503);
  const saved = await supabase
    .from('office_files')
    .insert({ request_id: id, path, name: file.name.slice(0, 180), actor: auth.user.email });
  if (saved.error) {
    await store.remove([path]);
    return reply(503);
  }
  return reply(204);
}

export async function GET(req: Request) {
  const auth=await verifyAdminAuth(['requests','customers']);
  if (!auth.authorized) return new Response(null,{status:403});
  const params=new URL(req.url).searchParams;
  const id=params.get('case'),file=params.get('file');
  if (!id || id.length>200) return new Response(null,{status:400});
  if (!file) {
    const files=(await caseFiles(id)).get(id) || [];
    return Response.json(files,{headers:{'Cache-Control':'private, no-store'}});
  }
  const {data,error}=await supabase.from('office_case_files').select('*')
    .eq('request_id',id).eq('file_id',file).maybeSingle();
  if (error || !data) return new Response(null,{status:error?503:404});
  const info=describeFile(data);
  const preview=info.image && params.get('preview')==='1';
  const signed=await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(data.path,90,
    preview ? {} : {download:info.name});
  if (!signed.data?.signedUrl) return new Response(null,{status:503});
  return new Response(null,{status:302,headers:{
    Location:signed.data.signedUrl,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
  }});
}
