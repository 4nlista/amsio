import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import RegisterFlow from "@/components/register/RegisterFlow";

export const metadata: Metadata = {
  title: "Register for AMSIO",
  description:
    "Register your child for the AMSIO International Olympiad and pay securely by card. Registration takes about five minutes.",
  alternates: { canonical: "https://amsio.org/register" },
};

export default function RegisterPage() {
  return (
    <>
      <Navbar />
      <main>
        <section className="gradient-hero pt-32 pb-12 md:pt-40 md:pb-16">
          <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
            <h1 className="font-[family-name:var(--font-display)] text-4xl font-bold tracking-tight text-white md:text-5xl">
              Register for AMSIO
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-lg text-white/70">
              Register one or more candidates and pay securely by card. It takes about five minutes.
            </p>
          </div>
        </section>
        <section className="bg-white py-12">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <RegisterFlow />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
