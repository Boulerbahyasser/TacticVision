"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { MonitorPlay, PlayCircle, Scissors, UploadCloud } from "lucide-react";
import { SiteHeader } from "@/components/layout/site-header";
import { AnimatedHeroPitch } from "@/components/pitch/animated-hero-pitch";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/brand/logo";

const STEPS = [
  { icon: UploadCloud, title: "Upload", body: "Choose your match video." },
  { icon: Scissors, title: "Trim", body: "Select the play you want to review." },
  { icon: MonitorPlay, title: "Analyse", body: "Explore runs and passing options." },
];

export default function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main className="relative overflow-hidden">
        <div className="bg-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_70%)]" />
        <div className="pointer-events-none absolute left-1/2 top-[-12rem] h-[32rem] w-[60rem] -translate-x-1/2 rounded-full bg-primary/10 blur-[120px]" />

        {/* hero */}
        <section className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-16 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
              <span className="size-1.5 rounded-full bg-primary" /> AI football analysis
            </span>
            <h1 className="mt-6 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
              See Football
              <br />
              <span className="bg-gradient-to-r from-primary via-emerald-300 to-accent bg-clip-text text-transparent">Differently</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
              Replay your match on a 2D pitch and test different passing options.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href="/upload">
                  <UploadCloud /> Upload video
                </Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href="/analysis/demo">
                  <PlayCircle /> Try the demo
                </Link>
              </Button>
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, delay: 0.15 }}>
            <AnimatedHeroPitch />
          </motion.div>
        </section>

        {/* how it works */}
        <section className="relative mx-auto max-w-7xl px-4 pb-20 sm:px-6">
          <div className="grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <motion.div
                key={s.title}
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08 }}
                className="relative rounded-2xl border border-line bg-panel/60 p-6"
              >
                <div className="mb-4 flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-xl bg-accent/10 text-accent">
                    <s.icon className="size-4" />
                  </span>
                  <span className="font-mono text-xs text-subtle">0{i + 1}</span>
                </div>
                <h3 className="font-display text-lg font-semibold">{s.title}</h3>
                <p className="mt-1.5 text-sm text-muted">{s.body}</p>
              </motion.div>
            ))}
          </div>
        </section>

        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-xs text-subtle sm:px-6">
            <span className="flex items-center gap-2">
              <LogoMark className="size-5" /> TactiVision AI · local MVP
            </span>
          </div>
        </footer>
      </main>
    </>
  );
}
