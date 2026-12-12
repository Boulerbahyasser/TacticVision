"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Crosshair, Footprints, GitCompareArrows, Layers3, MonitorPlay, PlayCircle, ScanSearch, ShieldCheck, UploadCloud, Users } from "lucide-react";
import { SiteHeader } from "@/components/layout/site-header";
import { AnimatedHeroPitch } from "@/components/pitch/animated-hero-pitch";
import { Button } from "@/components/ui/button";
import { LogoMark } from "@/components/brand/logo";

const FEATURES = [
  { icon: ScanSearch, title: "Player & ball detection", body: "YOLO detects players and the ball on every analysed frame — on CPU, no GPU required." },
  { icon: Footprints, title: "Multi-object tracking", body: "ByteTrack keeps stable IDs through crossings and short occlusions, so every run has a history." },
  { icon: Users, title: "Team classification", body: "Jersey colours are clustered in CIE-Lab space to separate the two teams. Correct any player in one click." },
  { icon: Crosshair, title: "Pitch calibration", body: "A homography maps the broadcast view onto a 105 × 68 m pitch, follows pans and zooms, and snaps to the painted lines." },
  { icon: GitCompareArrows, title: "Frame-accurate sync", body: "The video clock is the single source of truth. Pause, seek, step or change speed — both views move together." },
  { icon: Layers3, title: "2D pitch view", body: "Every player as a team-coloured dot on a top-down pitch, with IDs, the ball, trails and movement arrows — toggle what you need." },
];

const STEPS = [
  { icon: UploadCloud, title: "Upload a clip", body: "MP4, MOV or WebM. Short 15–60 s sequences work best." },
  { icon: Crosshair, title: "Calibrate the pitch", body: "Click 4+ pitch landmarks once; the pipeline does the rest." },
  { icon: MonitorPlay, title: "Analyse together", body: "Broadcast footage on the left, the tactical board on the right." },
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
              <span className="size-1.5 rounded-full bg-primary" /> AI tactical analysis for broadcast footage
            </span>
            <h1 className="mt-6 font-display text-5xl font-semibold leading-[1.02] tracking-tight sm:text-6xl lg:text-7xl">
              See Football
              <br />
              <span className="bg-gradient-to-r from-primary via-emerald-300 to-accent bg-clip-text text-transparent">Differently</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
              TactiVision AI turns a match clip into the kind of tactical breakdown you see on TV: every visible player detected, tracked and placed on a
              synchronized top-down pitch.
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
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-subtle">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-primary" /> Runs locally on your machine
              </span>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-primary" /> CPU-friendly
              </span>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-primary" /> Only observed players: no made-up positions
              </span>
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

        {/* features */}
        <section className="relative border-t border-line bg-panel/30">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
            <div className="mx-auto mb-12 max-w-2xl text-center">
              <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">From pixels to tactics</h2>
              <p className="mt-3 text-muted">A modular computer-vision pipeline — every stage replaceable, every limitation stated.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((f, i) => (
                <motion.div
                  key={f.title}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.05 }}
                  className="group rounded-2xl border border-line bg-panel p-6 transition-colors hover:border-primary/30"
                >
                  <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-110">
                    <f.icon className="size-5" />
                  </span>
                  <h3 className="mt-4 font-display text-base font-semibold">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-br from-primary/15 via-panel to-accent/10 p-10 text-center sm:p-14">
            <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">Break down your next match</h2>
            <p className="mx-auto mt-3 max-w-xl text-muted">Upload a clip, or open the simulated demo to explore the synchronized workspace right now.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button asChild size="lg">
                <Link href="/upload">
                  Start an analysis <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/dashboard">Open dashboard</Link>
              </Button>
            </div>
          </div>
        </section>

        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-xs text-subtle sm:px-6">
            <span className="flex items-center gap-2">
              <LogoMark className="size-5" /> TactiVision AI · local MVP
            </span>
            <span>Bring your own footage — no broadcast content is bundled.</span>
          </div>
        </footer>
      </main>
    </>
  );
}
