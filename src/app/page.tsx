import { cookies } from "next/headers";
import { Downloader } from "@/components/downloader";
import { isSignedIn, SESSION_COOKIE } from "@/server/session";

export default async function Page() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return <Downloader initiallySignedIn={isSignedIn(token)} />;
}
