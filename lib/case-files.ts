import {supabase} from './supabase';

type Stored = {
  request_id:string; file_id:string; name:string|null; mime:string|null;
  attached_at:string; kind:string; origin:string; path:string;
};
export function describeFile(f:Stored) {
  const ext=f.path.split('.').at(-1)?.toLowerCase();
  const mimeExt:Record<string,string>={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png',
    'image/heic':'heic','image/webp':'webp','image/gif':'gif','image/avif':'avif','image/tiff':'tiff'};
  const suffix=mimeExt[(f.mime||'').split(';')[0].toLowerCase()] || ext || 'bin';
  const base=f.name?.replace(/[\\/\r\n\u0000-\u001f]/g,'_').trim() ||
    (f.kind==='image'?'image':'document')+'-'+f.attached_at.slice(0,10)+'-'+f.path.split('/').at(-1)?.split('.')[0].slice(0,8);
  const name=/\.[a-z0-9]{1,10}$/i.test(base)?base:base+'.'+suffix;
  const url='/api/office/files?'+new URLSearchParams({case:f.request_id,file:f.file_id});
  return {name,url,origin:f.origin==='whatsapp'?'واتساپ':'دفتر',date:f.attached_at,
    image:['jpg','jpeg','gif','png','webp','avif'].includes(suffix)};
}

// Do not save signed URLs or private file paths in requests.files.
export async function caseFiles(id?:string) {
  const grouped=new Map<string,ReturnType<typeof describeFile>[]>();
  for(let offset=0;;offset+=500) {
    let q=supabase.from('office_case_files').select('*');
    if(id) q=q.eq('request_id',id);
    const {data,error}=await q.order('attached_at',{ascending:false}).order('file_id').range(offset,offset+499);
    if(error)throw Error('case files unavailable');
    for(const row of data as Stored[]) {
      const files=grouped.get(row.request_id) || [];
      files.push(describeFile(row));
      grouped.set(row.request_id,files);
    }
    if(data.length<500)return grouped;
  }
}
