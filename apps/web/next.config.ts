import type {NextConfig} from "next";

// On Workers, files in public/ skip this. public/_headers covers them there.
const config:NextConfig={
  headers:async()=>[{source:"/:path*",headers:[{key:"X-Content-Type-Options",value:"nosniff"}]}]
};
export default config;
