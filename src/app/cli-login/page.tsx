import { AccountFlowView } from '@/components/AccountFlowView';
export const dynamic='force-dynamic';
export const metadata={title:'Sign in to OXINT',robots:{index:false,follow:false},referrer:'no-referrer' as const};
export default function Page(){return <AccountFlowView/>}
