import {Address,FeeBumpTransaction,TransactionBuilder} from "@stellar/stellar-sdk";
import {network} from "./chain.ts";

// The one transaction from an ordinary wallet that the relay pays for: a signed claim that pays its own signer.
export function walletClaim(envelope:unknown,vault:string){
  if(typeof envelope!=="string")throw Error("Malformed request");
  const tx=TransactionBuilder.fromXdr(envelope,network);
  if(tx instanceof FeeBumpTransaction)throw Error("Fee bumps are not allowed");
  // Channels would treat an unsigned transaction as a request to run it from its own account.
  if(!tx.signatures.length)throw Error("The claim is not signed");
  const [op,...more]=tx.operations;
  if(more.length||op?.type!=="invokeHostFunction"||(op.source&&op.source!==tx.source)||tx.memo.type!=="none")throw Error("Only a single claim is allowed");
  if(op.func.type!=="hostFunctionTypeInvokeContract")throw Error("Unsupported host function");
  const call=op.func.value;
  if(Address.fromScAddress(call.contractAddress).toString()!==vault||call.functionName.toString()!=="claim"||call.args.length!==4)throw Error("Only claims are sponsored");
  if(Address.fromScVal(call.args[1]).toString()!==tx.source)throw Error("The claim pays someone else");
  for(const {credentials,rootInvocation} of op.auth??[]){
    const authorized=rootInvocation.function;
    if(credentials.type!=="sorobanCredentialsSourceAccount"||rootInvocation.subInvocations.length||
      authorized.type!=="sorobanAuthorizedFunctionTypeContractFn"||!call.equals(authorized.value))throw Error("Unexpected authorization");
  }
  const envelopeValue=tx.toEnvelope();
  if(envelopeValue.type!=="envelopeTypeTx"||envelopeValue.value.tx.ext.type!=="sorobanData")throw Error("The claim is not prepared");
  return {tx,resourceFee:BigInt(envelopeValue.value.tx.ext.value.resourceFee)};
}
