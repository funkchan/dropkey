import type {Account,Sponsor} from "../apps/web/lib/api.ts";
export declare const sponsor:Sponsor;
export declare function findAccount(credential:string):Promise<Account|undefined>;
