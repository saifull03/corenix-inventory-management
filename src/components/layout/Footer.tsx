'use client';

import React, { useState } from 'react';
import { useSiteName } from '@/components/SiteNameProvider';
import { showToast } from '@/components/Toast';
import Link from 'next/link';
import {
  ShieldCheck,
  MapPin,
  Phone,
  Mail,
  Clock,
  CreditCard,
  Award,
  Truck,
  Lock,
  Send,
} from 'lucide-react';

function ColumnTitle({ children }: { children: React.ReactNode }) {
  return (
    <h4 className="text-white font-bold text-[13px] uppercase tracking-[0.12em]">
      {children}
      <span className="mt-2 block h-0.5 w-8 rounded-full bg-gradient-to-r from-blue-500 to-orange-500" />
    </h4>
  );
}

function FooterLink({ href, children, strong }: { href: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <li>
      <Link
        href={href}
        className={`inline-flex items-center gap-1.5 transition-colors hover:text-white ${
          strong ? 'font-semibold text-slate-200' : 'text-slate-400'
        }`}
      >
        <span className="h-1 w-1 rounded-full bg-blue-500/70" />
        {children}
      </Link>
    </li>
  );
}

export default function Footer() {
  const siteName = useSiteName();
  const [email, setEmail] = useState('');
  const [joining, setJoining] = useState(false);
  const initial = (siteName || 'B').trim().charAt(0).toUpperCase();

  const joinNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (joining) return;
    setJoining(true);
    try {
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        showToast('Subscribed — you are on the list for stock drops and offers.', 'success');
        setEmail('');
      } else {
        showToast(data.error || 'Please enter a valid email address.', 'error');
      }
    } catch {
      showToast('Something went wrong. Please try again.', 'error');
    } finally {
      setJoining(false);
    }
  };

  return (
    <footer className="mt-20 text-sm text-slate-300 transition-colors">
      {/* Accent line */}
      <div className="h-1 bg-gradient-to-r from-blue-600 via-blue-500 to-orange-500" />

      {/* Value Proposition Highlights */}
      <div className="bg-navy-900">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-9 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: <Award className="h-6 w-6" />,
              title: '100% Genuine Tech',
              text: 'Official distributor warranty directly from brands.',
            },
            {
              icon: <ShieldCheck className="h-6 w-6" />,
              title: 'Dedicated RMA Center',
              text: 'Live service tracking and component repair hub.',
            },
            {
              icon: <Truck className="h-6 w-6" />,
              title: 'Rapid Delivery & Pickup',
              text: 'Pick up from Shop 1, Shop 2 or ship across BD.',
            },
            {
              icon: <CreditCard className="h-6 w-6" />,
              title: 'EMI & Digital Payments',
              text: '0% EMI on major credit cards, bKash & Nagad.',
            },
          ].map((v) => (
            <div key={v.title} className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl border border-blue-500/25 bg-blue-500/10 text-blue-400">
                {v.icon}
              </div>
              <div>
                <h4 className="text-sm font-bold text-white">{v.title}</h4>
                <p className="text-xs leading-relaxed text-slate-400">{v.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Newsletter band */}
      <div className="border-y border-white/5 bg-navy-950">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 py-7 md:flex-row md:items-center">
          <div>
            <h4 className="text-base font-bold text-white">Get stock-drop alerts &amp; exclusive offers</h4>
            <p className="mt-0.5 text-xs text-slate-400">
              Join the {siteName} insider list — new GPU arrivals, price drops and sale alerts, straight to your inbox.
            </p>
          </div>
          <form onSubmit={joinNewsletter} className="flex w-full max-w-md items-center gap-2">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your email address"
              className="flex-1 rounded-xl border border-slate-700 bg-navy-900 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={joining}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {joining ? 'Joining…' : 'Subscribe'}
            </button>
          </form>
        </div>
      </div>

      {/* Main Footer Links */}
      <div className="bg-navy-950">
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4">
          {/* Brand & Contact */}
          <div className="space-y-4">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-blue-800 text-lg font-black text-white shadow-lg shadow-blue-950/50">
                {initial}
              </span>
              <span className="text-2xl font-black tracking-tight text-white">{siteName}</span>
            </Link>
            <p className="text-xs leading-relaxed text-slate-400">
              {siteName} is one of Bangladesh&apos;s most trusted destinations for genuine computer hardware,
              gaming gear and custom PC builds — backed by official warranty and an in-house service hub.
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex items-center gap-2.5 text-slate-300">
                <Phone className="h-4 w-4 flex-shrink-0 text-blue-400" />
                <span>+880 9600-267364</span>
              </div>
              <div className="flex items-center gap-2.5 text-slate-300">
                <Mail className="h-4 w-4 flex-shrink-0 text-blue-400" />
                <span>support@corenix.com.bd</span>
              </div>
              <div className="flex items-center gap-2.5 text-slate-300">
                <Clock className="h-4 w-4 flex-shrink-0 text-blue-400" />
                <span>Saturday – Thursday: 10:00 AM – 9:00 PM</span>
              </div>
            </div>
          </div>

          {/* Showrooms */}
          <div className="space-y-4">
            <ColumnTitle>Showrooms &amp; Locations</ColumnTitle>
            <ul className="space-y-3.5 text-xs">
              {[
                { name: 'Shop 1: Uttara Flagship', addr: 'Sector 3, Uttara Model Town, Dhaka-1230' },
                { name: 'Shop 2: Dhanmondi Branch', addr: 'Road 27, Dhanmondi, Dhaka-1209' },
                { name: 'Central Distribution', addr: 'Tejgaon Industrial Area, Dhaka-1208' },
                { name: 'RMA & Service Hub', addr: 'Level 4, IT Plaza, Agargaon, Dhaka' },
              ].map((s) => (
                <li key={s.name} className="space-y-0.5">
                  <strong className="flex items-center gap-1.5 font-semibold text-slate-200">
                    <MapPin className="h-3.5 w-3.5 text-blue-400" /> {s.name}
                  </strong>
                  <p className="pl-5 text-slate-400">{s.addr}</p>
                </li>
              ))}
            </ul>
          </div>

          {/* Customer Care */}
          <div className="space-y-4">
            <ColumnTitle>Customer Care</ColumnTitle>
            <ul className="space-y-2.5 text-xs">
              <FooterLink href="/about">About {siteName}</FooterLink>
              <FooterLink href="/contact">Contact Us</FooterLink>
              <FooterLink href="/warranty-policy">Warranty &amp; Service Policy</FooterLink>
              <FooterLink href="/rma">RMA Case Tracking</FooterLink>
              <FooterLink href="/stores">Branch Showroom Locator</FooterLink>
              <FooterLink href="/complaint">Submit a Complaint</FooterLink>
              <FooterLink href="/admin" strong>
                Admin &amp; Staff Portal
              </FooterLink>
            </ul>
          </div>

          {/* Tools & Popular Categories */}
          <div className="space-y-4">
            <ColumnTitle>Tools &amp; Popular Categories</ColumnTitle>
            <ul className="space-y-2.5 text-xs">
              <FooterLink href="/pc-builder" strong>
                PC Compatibility Builder
              </FooterLink>
              <FooterLink href="/ups-calculator">UPS &amp; Power Calculator</FooterLink>
              <FooterLink href="/emi-calculator">Credit Card EMI Calculator</FooterLink>
            </ul>
            <div className="flex flex-wrap gap-1.5 pt-1 text-xs">
              {[
                { label: 'Graphics Card', href: '/graphics-card' },
                { label: 'Gaming Laptop', href: '/gaming-laptop' },
                { label: 'NVMe SSD', href: '/ssd' },
                { label: 'Processor', href: '/processor' },
                { label: 'Motherboard', href: '/motherboard' },
                { label: 'Monitor', href: '/monitor' },
              ].map((c) => (
                <Link
                  key={c.href}
                  href={c.href}
                  className="rounded-lg border border-slate-700/80 bg-navy-900 px-2.5 py-1 font-medium text-slate-200 transition-colors hover:border-blue-500/60 hover:text-white"
                >
                  {c.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="border-t border-white/5 bg-[#070d1a] px-4 py-5 text-xs text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3.5 sm:flex-row">
          <p>
            © {new Date().getFullYear()} {siteName} Technologies Ltd. All Rights Reserved.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
              <Lock className="h-3.5 w-3.5 text-emerald-400" /> Secure Payments:
            </span>
            {['bKash', 'Nagad', 'Visa', 'Mastercard', 'Cash on Delivery'].map((pay) => (
              <span
                key={pay}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-slate-200"
              >
                {pay}
              </span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
