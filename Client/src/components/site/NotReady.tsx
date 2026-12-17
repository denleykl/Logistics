/** All there is to show before the API has answered for the first time: no name, no text, no colours. It tries again by itself. */
export default function NotReady() {
  return (
    <main className="mx-auto max-w-xl px-4 py-24">
      <meta httpEquiv="refresh" content="5" />
      <h1 className="title text-2xl">This site is starting up</h1>
      <p className="mt-3">It will open here in a moment.</p>
      {process.env.NODE_ENV === 'development' && <p className="mt-3">Waiting for the API. Start it with <code>npm run dev</code> in Server/.</p>}
    </main>
  )
}
