import {cva,type VariantProps} from 'class-variance-authority'
import {twMerge} from 'tailwind-merge'
import type {ComponentProps} from 'react'
import {HouseHeart} from 'lucide-react'
const styles=cva('inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-xl font-semibold text-sm transition-colors disabled:opacity-50',{variants:{variant:{primary:'bg-emerald-700 hover:bg-emerald-800 text-white',outline:'border border-[var(--line)] hover:bg-[var(--wash)]',ghost:'hover:bg-[var(--wash)]',danger:'text-red-700 bg-red-50 hover:bg-red-100'}},defaultVariants:{variant:'primary'}})
export function Button({className,variant,...props}:ComponentProps<'button'>&VariantProps<typeof styles>){return <button className={twMerge(styles({variant}),className)} {...props}/>}
export function Brand(){return <div className="brand"><span><HouseHeart size={23}/></span>My Small Family</div>}
export type Translate=(id:string,en:string)=>string
