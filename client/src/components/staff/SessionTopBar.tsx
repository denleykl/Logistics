import { getSession } from '@/lib/session-server'
import TopBar from './TopBar'

/** Reads the session cookie (dynamic data), so callers wrap this in <Suspense>. */
export default async function SessionTopBar() {
  const session = await getSession()
  return <TopBar email={session?.email ?? ''} />
}
