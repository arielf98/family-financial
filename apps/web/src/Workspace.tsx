import {useEffect,useRef,useState,type ReactNode} from 'react'
import {BrowserRouter,NavLink,useLocation} from 'react-router'
import {QueryClient,QueryClientProvider,useQuery} from '@tanstack/react-query'
import {useForm} from 'react-hook-form'
import {Wallet as WalletIcon,Landmark,Banknote,ShoppingCart,House,Heart,Car,Gift,Tags,Users,LogOut,Menu,Plus,X,Pencil,Archive,Merge,Eye,EyeOff,KeyRound,ShieldCheck,ArrowRight} from 'lucide-react'
import {total,category,walletCreate,walletEdit,invite,colors,icons,walletKinds,type Session,type Family,type Category,type Wallet} from '@msf/shared'
import {Brand,Button,type Translate} from './ui'
import {request,passkey} from './api'
type Props={session:Session;t:Translate;controls:ReactNode;clear:()=>void}
type Action={kind:'wallet';item?:Wallet}|{kind:'category';item?:Category}|{kind:'archive';item:Category|Wallet}|{kind:'merge';item:Category}|{kind:'invite'}|{kind:'disable';item:Family['members'][number]}
const symbols={wallet:WalletIcon,bank:Landmark,cash:Banknote,cart:ShoppingCart,home:House,heart:Heart,car:Car,gift:Gift}
function Icon({item}:{item:Category|Wallet}){
 const Glyph=symbols[item.icon]
 return <span className={'glyph '+item.color}><Glyph size={20}/></span>
}
function errorText(e:unknown,t:Translate){
 switch(e instanceof Error?e.message:''){
 case 'REAUTHENTICATE':return t('Masuk kembali untuk verifikasi baru.','Sign in again for fresh verification.')
 case 'NON_ZERO':return t('Saldo harus nol sebelum dompet diarsipkan.','Only a zero-balance wallet can be archived.')
 case 'STALE':return t('Data telah berubah. Tutup dan muat ulang.','Record changed. Close and refresh.')
 case 'CONFLICT':return t('Periksa nama ganda, batas jumlah, atau kategori yang masih terhubung.','Check duplicate names, limits or linked categories.')
 case 'INVALID_INPUT':return t('Periksa nama, pilihan, dan nominal rupiah bulat.','Check name, selections and whole rupiah amounts.')
 case 'SLOW_DOWN':return t('Terlalu banyak permintaan. Coba lagi nanti.','Too many requests. Try again later.')
 default:return t('Permintaan gagal. Periksa koneksi lalu coba lagi.','Request failed. Check your connection and retry.')
 }
}
const roleName=(r:string,t:Translate)=>r==='owner'?t('Pemilik','Owner'):r==='member'?t('Anggota','Member'):t('Pembaca','Viewer')
const label=(c:Category,t:Translate)=>t(c.name,c.label??c.name)
function Editor({action,family,t,base,close,done}:{action:Action;family:Family;t:Translate;base:string;close:()=>void;done:()=>Promise<void>}){
 const dialog=useRef<HTMLDialogElement>(null)
 const [error,setError]=useState(''),[code,setCode]=useState('')
 const [key]=useState(()=>crypto.randomUUID())
 const {register,handleSubmit,watch,formState:{isSubmitting}}=useForm<Record<string,string>>()
 useEffect(()=>{const element=dialog.current!;element.showModal();return()=>element.close()},[])
 const a=action
 const item=(a.kind==='wallet'||a.kind==='category')?a.item:undefined
 const kind=watch('kind')??item?.kind??'expense'
 const submit=handleSubmit(async values=>{
 setError('')
 const send=(path:string,data:unknown,method='POST')=>request(base+path,method,data,key)
 try{
 const common={name:values.name,kind:values.kind,color:values.color,icon:values.icon}
 if(a.kind==='wallet'){
 const data={...common,owner:values.owner,included:Boolean(values.included)}
 if(a.item)await send('/wallets/'+a.item.id,{...walletEdit.parse(data),version:a.item.version},'PATCH')
 else await send('/wallets',walletCreate.parse({...data,opening:values.opening}))
 }else if(a.kind==='category'){
 const data=category.parse({...common,parent:values.parent||null})
 if(a.item)await send('/categories/'+a.item.id,{...data,version:a.item.version},'PATCH')
 else await send('/categories',data)
 }else if(a.kind==='archive'){
 await send(('opening' in a.item?'/wallets/':'/categories/')+a.item.id+'/archive',{version:a.item.version})
 }else if(a.kind==='merge'){
 const target=family.categories.find(row=>row.id===values.target)!
 await send('/categories/'+a.item.id+'/merge',{target:target.id,targetVersion:target.version,version:a.item.version,confirm:true})
 }else if(a.kind==='disable'){
 await send('/members/'+a.item.id+'/disable',{})
 }else{
 const result=await request<{code:string}>(base+'/invitations','POST',invite.parse({name:values.name,role:values.role}))
 setCode(result.code);return
 }
 await done()
 }catch(e){setError(e instanceof Error&&e.name==='ZodError'?errorText(Error('INVALID_INPUT'),t):errorText(e,t))}
 })
 const title=a.kind==='wallet'?(item?t('Ubah dompet','Edit wallet'):t('Tambah dompet','Add wallet')):a.kind==='category'?(item?t('Ubah kategori','Edit category'):t('Tambah kategori','Add category')):a.kind==='invite'?t('Undang anggota','Invite member'):a.kind==='merge'?t('Gabungkan kategori','Merge categories'):a.kind==='disable'?t('Cabut akses','Remove access'):t('Arsipkan','Archive')
 const targets=a.kind==='merge'?family.categories.filter(row=>!row.archived&&row.id!==a.item.id&&row.parent===a.item.parent&&row.kind===a.item.kind):[]
 return <dialog ref={dialog} aria-labelledby="editor-title" onCancel={e=>{e.preventDefault();if(!isSubmitting)close()}}><div className="bar"><h2 id="editor-title">{title}</h2><Button variant="ghost" disabled={isSubmitting} aria-label={t('Tutup','Close')} onClick={close}><X/></Button></div>
 {code?<div className="stack"><p>{t('Kirim langsung kepada penerima. Kode sekali pakai ini berlaku 15 menit.','Deliver directly to the recipient. Single use, expires in 15 minutes.')}</p><label>{t('Kode undangan','Invitation code')}<textarea readOnly value={code} onFocus={e=>e.target.select()}/></label><Button onClick={close}>{t('Selesai','Done')}</Button></div>:
 <form onSubmit={submit}>
 {['wallet','category','invite'].includes(a.kind)&&<label>{t('Nama','Name')}<input required maxLength={48} autoFocus defaultValue={item?.name} {...register('name')}/></label>}
 {a.kind==='wallet'&&<>
 <label>{t('Jenis dompet','Wallet type')}<select defaultValue={a.item?.kind} {...register('kind')}>{walletKinds.map((k,i)=><option key={k} value={k}>{t(['Bank','Tunai','Dompet digital','Tabungan','Investasi'][i]!,['Bank','Cash','E-wallet','Savings','Investment'][i]!)}</option>)}</select></label>
 <label>{t('Pemilik','Owner')}<select required defaultValue={a.item?.owner??family.members.find(m=>m.role==='owner')?.id} {...register('owner')}>{family.members.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
 {!a.item&&<label>{t('Saldo awal (Rp)','Opening balance (Rp)')}<input required inputMode="numeric" pattern="0|[1-9][0-9]{0,11}" defaultValue="0" {...register('opening')}/><small>{t('Rupiah bulat, maksimal 12 digit. Saldo awal tidak dapat diubah setelah disimpan.','Whole rupiah, up to 12 digits. The opening amount cannot be edited after saving.')}</small></label>}
 <label className="check"><input type="checkbox" defaultChecked={a.item?.included??true} {...register('included')}/>{t('Sertakan dalam total','Include in total')}</label>
 </>}
 {a.kind==='category'&&<>
 <label>{t('Jenis','Type')}<select defaultValue={a.item?.kind} {...register('kind')}>{(!a.item||a.item.kind==='expense')&&<option value="expense">{t('Pengeluaran','Expense')}</option>}{(!a.item||a.item.kind==='income')&&<option value="income">{t('Pemasukan','Income')}</option>}</select></label>
 <label>{t('Induk','Parent')}<select key={kind} defaultValue={a.item?.parent??''} {...register('parent')}><option value="">{t('Kategori utama','Top level')}</option>{family.categories.filter(row=>!row.parent&&!row.archived&&row.kind===kind&&row.id!==a.item?.id).map(row=><option key={row.id} value={row.id}>{label(row,t)}</option>)}</select></label>
 </>}
 {(a.kind==='category'||a.kind==='wallet')&&<div className="pair"><label>{t('Ikon','Icon')}<select defaultValue={item?.icon??(a.kind==='category'?'cart':'wallet')} {...register('icon')}>{icons.map((icon,i)=><option key={icon} value={icon}>{t(['Dompet','Bank','Uang','Troli','Rumah','Hati','Mobil','Hadiah'][i]!,icon)}</option>)}</select></label><label>{t('Warna','Color')}<select defaultValue={item?.color} {...register('color')}>{colors.map((color,i)=><option key={color} value={color}>{t(['Hijau','Biru','Merah muda','Kuning','Ungu'][i]!,color)}</option>)}</select></label></div>}
 {a.kind==='invite'&&<label>{t('Hak akses','Access')}<select {...register('role')}><option value="viewer">{roleName('viewer',t)}</option><option value="member">{roleName('member',t)}</option></select></label>}
 {a.kind==='merge'&&<><p>{t('Arsipkan dan arahkan kategori ini ke tujuan yang dipilih. Riwayat tetap disimpan.','Archive this category and link it to the selected destination. History is retained.')}</p><strong>{label(a.item,t)}</strong><label>{t('Kategori tujuan','Destination')}<select required {...register('target')}><option value="">{t('Pilih kategori','Select category')}</option>{targets.map(row=><option key={row.id} value={row.id}>{label(row,t)}</option>)}</select></label><label className="check"><input required type="checkbox"/>{t('Saya menyetujui penggabungan ini','I confirm this merge')}</label></>}
 {(a.kind==='archive'||a.kind==='disable')&&<p>{a.item.name} · {a.kind==='archive'?t('Catatan akan diarsipkan dan tetap tersimpan.','This record will be archived and retained.'):t('Semua sesi anggota ini akan kehilangan akses.','All sessions for this member will lose access.')}</p>}
 {error&&<p role="alert">{error}</p>}
 <Button disabled={isSubmitting||a.kind==='merge'&&!targets.length}>{isSubmitting?t('Menyimpan…','Saving…'):a.kind==='invite'?t('Buat undangan','Create invitation'):['archive','merge','disable'].includes(a.kind)?t('Konfirmasi','Confirm'):t('Simpan','Save')}</Button>
 </form>}</dialog>
}
function Home({session,t,controls,clear}:Props){
 const base='/workspaces/'+session.workspace
 const query=useQuery({queryKey:['family',session.workspace],queryFn:()=>request<Family>(base+'/foundation'),retry:false})
 const [collapsed,setCollapsed]=useState(false),[action,setAction]=useState<Action>(),[masked,setMasked]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[filter,setFilter]=useState('expense')
 const family=query.data
 const owner=session.role==='owner'
 const nav=[{to:'/',icon:WalletIcon,title:t('Dompet','Wallets')},{to:'/categories',icon:Tags,title:t('Kategori','Categories')},{to:'/family',icon:Users,title:t('Keluarga','Family')}]
 const path=useLocation().pathname
 const section=nav.find(n=>n.to===path)??nav[0]!
 const wallet=section.to==='/',cats=section.to==='/categories'
 const money=(value:bigint)=>masked?'••••••':new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(value)
 useEffect(()=>{if(message){const timer=setTimeout(()=>setMessage(''),3200);return()=>clearTimeout(timer)}},[message])
 async function logout(all=false){
 try{await request('/auth/logout','POST',{all});clear()}catch(e){setError(errorText(e,t))}
 }
 const active=family?.wallets.filter(w=>!w.archived)??[]
 const categories=family?.categories.filter(c=>!c.archived&&c.kind===filter)??[]
 const actions=(row:Category|Wallet)=>owner?<div className="actions"><Button variant="ghost" aria-label={t('Ubah ','Edit ')+row.name} onClick={()=>setAction('opening' in row?{kind:'wallet',item:row}:{kind:'category',item:row})}><Pencil size={17}/></Button>
 {'parent' in row&&categories.some(c=>c.id!==row.id&&c.parent===row.parent)&&<Button variant="ghost" aria-label={t('Gabung ','Merge ')+row.name} onClick={()=>setAction({kind:'merge',item:row})}><Merge size={17}/></Button>}
 <Button variant="ghost" aria-label={t('Arsipkan ','Archive ')+row.name} onClick={()=>setAction({kind:'archive',item:row})}><Archive size={17}/></Button></div>:null
 return <div className={'shell '+(collapsed?'compact':'')}>
 <aside><Brand/><Button variant="ghost" className="collapse" aria-label={t('Ubah navigasi','Toggle navigation')} onClick={()=>setCollapsed(!collapsed)}><Menu size={20}/></Button>
 <nav>{nav.map(n=><NavLink key={n.to} to={n.to} aria-label={n.title} end onClick={()=>{setError('');void query.refetch()}}><n.icon size={20}/><span>{n.title}</span></NavLink>)}</nav>
 <div className="profile"><b>{session.name}</b><small>{roleName(session.role,t)}</small></div></aside>
 <main className="content"><header className="bar"><strong>{session.family}</strong>{controls}<Button variant="ghost" aria-label={t('Keluar','Sign out')} onClick={()=>logout()}><LogOut size={18}/></Button></header>
 <div className="page">
 <div className="bar title"><h1>{section.title}</h1>{family&&(owner||cats&&session.role==='member')&&<Button onClick={()=>setAction(wallet?{kind:'wallet'}:cats?{kind:'category'}:{kind:'invite'})}><Plus size={18}/>{wallet?t('Tambah dompet','Add wallet'):cats?t('Tambah kategori','Add category'):t('Undang anggota','Invite member')}</Button>}</div>
 {error&&<p role="alert">{error}</p>}
 {query.isPending?<div className="skeleton" aria-busy="true">{t('Memuat…','Loading…')}</div>:query.isError?<p role="alert">{errorText(query.error,t)} <Button onClick={()=>query.refetch()}>{t('Coba lagi','Retry')}</Button></p>:family&&<>
 {wallet?<><section className="balance"><div className="bar">{t('Total saldo awal','Total opening balance')}<Button className="hover:bg-emerald-800" variant="ghost" onClick={()=>setMasked(!masked)} aria-label={t('Tampilkan atau sembunyikan saldo','Toggle balance visibility')}>{masked?<EyeOff size={20}/>:<Eye size={20}/>}</Button></div><strong>{money(total(active))}</strong><span>{active.filter(w=>w.included).length} {t('dompet dalam total','wallets included')}</span></section>
 <div className="list">{!active.length&&<div className="empty"><WalletIcon size={34}/><h2>{t('Belum ada dompet','No wallets yet')}</h2><p>{t('Pemilik dapat menambahkan rekening bank, uang tunai, atau tabungan.','The owner can add a bank account, cash or savings.')}</p></div>}
 {active.map(w=><div className="row" key={w.id}><Icon item={w}/><div className="detail"><b>{w.name}</b><small>{family.members.find(m=>m.id===w.owner)?.name??t('Nonaktif','Inactive')} · {w.opened}{!w.included&&t(' · Dikecualikan',' · Excluded')}</small></div><strong>{money(BigInt(w.opening))}</strong>{actions(w)}</div>)}</div>
 </>:cats?<><div className="tabs">{['expense','income'].map((v,i)=><Button key={v} variant={v===filter?'primary':'ghost'} aria-pressed={v===filter} onClick={()=>setFilter(v)}>{i?t('Pemasukan','Income'):t('Pengeluaran','Expenses')}</Button>)}</div>
 <div className="list">{!categories.length&&<p className="empty">{t('Belum ada kategori','No categories yet')}</p>}{categories.filter(r=>!r.parent).flatMap(root=>[root,...categories.filter(r=>r.parent===root.id)]).map(c=><div className={'row '+(c.parent?'child':'')} key={c.id}><Icon item={c}/><div className="detail">{label(c,t)}</div>{actions(c)}</div>)}</div></>:<>
 <div className="list">{family.members.map(m=><div key={m.id} className="row"><span className="glyph emerald">{m.name.slice(0,1)}</span><div className="detail"><b>{m.name}</b><small>{roleName(m.role,t)}</small></div>{owner&&m.role!=='owner'&&<Button variant="danger" onClick={()=>setAction({kind:'disable',item:m})}>{t('Cabut akses','Remove access')}</Button>}</div>)}</div>
 <div className="list stack security"><h2><ShieldCheck size={20}/>{t('Keamanan akun','Account security')}</h2><p>{t('Daftarkan perangkat cadangan agar tetap bisa mengakses akun.','Register a spare device to keep access to your account.')}</p><Button variant="outline" onClick={async()=>{try{await passkey('spare');setMessage(t('Passkey tersimpan','Passkey saved'))}catch(e){setError(errorText(e,t))}}}><KeyRound size={18}/>{t('Tambah passkey','Add passkey')}</Button><Button variant="outline" onClick={()=>logout(true)}>{t('Keluar dari semua perangkat','Sign out everywhere')}<ArrowRight size={18}/></Button></div></>}
 {action&&<Editor action={action} family={family} t={t} base={base} close={()=>{setAction(undefined);void query.refetch()}} done={async()=>{setAction(undefined);setMessage(t('Perubahan tersimpan','Changes saved'));await query.refetch()}}/>}
 </>}
 {message&&<div className="toast" role="status">{message}</div>}
 </div></main></div>
}
export default function Workspace(props:Props){
 const [client]=useState(()=>new QueryClient())
 useEffect(()=>()=>client.clear(),[client])
 return <BrowserRouter><QueryClientProvider client={client}><Home {...props}/></QueryClientProvider></BrowserRouter>
}
