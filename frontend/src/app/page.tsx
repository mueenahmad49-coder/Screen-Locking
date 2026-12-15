import Link from "next/link";
import { ThemeSwitch } from "@/app/components/theme-provider";
import { Brand, UiIcon, type Glyph } from "@/app/components/brand";

const features: { icon: Glyph; title: string; text: string }[] = [
  { icon: "calendar", title: "Organized contests", text: "Publish assessments, set schedules and manage registrations." },
  { icon: "shield", title: "Secure quiz sessions", text: "Fullscreen quiz controls and configurable exam security policies." },
  { icon: "results", title: "Assessment results", text: "Review answers, grade submissions and publish results." },
];

export default function Home() {
  return <main className="pc-home">
    <header className="pc-home-header"><Link href="/"><Brand/></Link><nav aria-label="Main navigation"><ThemeSwitch/><Link href="/login" className="pc-secondary-button">Sign in</Link><Link href="/register" className="pc-primary-button">Create account</Link></nav></header>
    <section className="pc-home-hero"><div><h1>Online assessments.<br/><span>Built for focus.</span></h1><p>Manage contests, take quizzes and review results in one assessment platform.</p><div className="pc-home-actions"><Link href="/login" className="pc-primary-button">Go to your dashboard <UiIcon name="arrow" size={19}/></Link><Link href="/register" className="pc-secondary-button">Register as a participant</Link></div></div><aside className="pc-home-preview" aria-label="Assessment workflow"><div className="pc-home-preview-heading"><span className="pc-mark"><UiIcon name="shield" size={23}/></span><h2>Assessment workflow</h2></div><ol>{[{title:"Register for a contest",icon:"calendar"},{title:"Verify your quiz setup",icon:"shield"},{title:"Attempt the quiz",icon:"questions"},{title:"View your results",icon:"results"}].map((step, index)=><li key={step.title}><span className="pc-workflow-icon"><UiIcon name={step.icon as Glyph}/></span><span>{step.title}</span><span className="pc-workflow-number">{index+1}</span></li>)}</ol></aside></section>
    <section className="pc-home-features"><h2>Everything in one place</h2><div>{features.map(feature => <article key={feature.title}><span className="pc-action-icon"><UiIcon name={feature.icon} size={25}/></span><h3>{feature.title}</h3><p>{feature.text}</p></article>)}</div></section>
    <footer className="pc-home-footer">ProctorContest · Online assessment platform</footer>
  </main>;
}
