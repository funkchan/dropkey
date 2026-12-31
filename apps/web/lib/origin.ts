// Share links, the passkey relying party and the relay's origin check all use this one origin.
export function appOrigin(configured:string,current:string){
  if(configured)return new URL(configured).origin;
  const {hostname,origin}=new URL(current);
  if(hostname==="localhost"||hostname==="127.0.0.1")return origin;
  throw Error("NEXT_PUBLIC_APP_URL must be set outside local development.");
}
