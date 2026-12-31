import {Header} from "../lib/ui";
import {preview} from "../lib/metadata";

export const metadata=preview("/","Page not found · Dropkey");
export default function NotFound(){
  return <main className="mx-auto max-w-5xl px-5 py-7">
    <Header/>
    <section className="panel empty">
      <img width="56" height="56" src="/brand/concept-a-mark-light.svg" alt=""/>
      <h1>Page not found</h1>
      <p>Check the address, or start a new drop.</p>
      <div className="actions"><a className="button primary" href="/">Create a drop</a><a className="button" href="/vault">Open Your Claims</a></div>
    </section>
  </main>;
}
