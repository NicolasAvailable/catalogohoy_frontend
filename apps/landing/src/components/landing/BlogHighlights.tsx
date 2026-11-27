import { ArrowUpRight } from "lucide-react";
import { ARTICLES } from "@/blog";
import BlogCover from "./BlogCover";

export default function BlogHighlights() {
  return (
    <section aria-labelledby="blog-highlights" className="container mx-auto max-w-6xl px-6 py-20">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <h2 id="blog-highlights" className="font-display text-4xl font-bold tracking-tight">Guías para tu negocio</h2>
        <a href="/blog" className="catalog-demo">Ver todo el blog <ArrowUpRight size={16} /></a>
      </div>
      <div className="grid gap-8 md:grid-cols-3">
        {ARTICLES.slice(0, 3).map(article => (
          <a className="group" href={`/blog/${article.category}/${article.slug}`} key={article.slug}>
            <BlogCover article={article} className="h-44 overflow-hidden rounded-xl" />
            <h3 className="mt-4 text-xl font-semibold leading-snug group-hover:underline">{article.title}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{article.readMinutes} min de lectura</p>
          </a>
        ))}
      </div>
    </section>
  );
}
