import { AccountFlowView } from '@/components/AccountFlowView';
export const dynamic='force-dynamic';
export const metadata={title:'Recover your OXINT account',robots:{index:false,follow:false},referrer:'no-referrer' as const};
export default function Page(){return <AccountFlowView recovery/>}
