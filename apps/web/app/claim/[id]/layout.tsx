import {preview} from "../../../lib/metadata";

// The address leaves out the part after #, which never reaches the server. The title never names the drop.
export async function generateMetadata({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  return preview(/^[1-9]\d{0,19}$/.test(id)?"/claim/"+id:"/","Claim your drop · Handavi","Someone sent you money on Stellar Testnet. Open your link to claim it. You pay no fee.");
}
export default function Layout({children}:{children:React.ReactNode}){return children;}
