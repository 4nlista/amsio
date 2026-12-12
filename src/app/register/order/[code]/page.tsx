import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import OrderClient from "./OrderClient";

export const metadata: Metadata = {
  title: "Your registration",
  robots: { index: false, follow: false },
  // The access token is in the URL: never leak it through the Referer header.
  referrer: "no-referrer",
};

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { code } = await params;
  const sp = await searchParams;
  const token = Array.isArray(sp.token) ? sp.token[0] : sp.token;
  return (
    <>
      <Navbar />
      <main>
        <div className="gradient-hero h-28 md:h-36" aria-hidden />
        <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
          <OrderClient code={code} token={token ?? ""} />
        </div>
      </main>
      <Footer />
    </>
  );
}
