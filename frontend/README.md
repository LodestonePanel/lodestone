This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result. From the repository root, `moon run root:all` starts this dev server together with the Rust API.

This app is the Lodestone Panel Minecraft server UI: `/login` and `/register` authenticate against the API through a `/v1/*` rewrite, `/dashboard` lists servers, and `/dashboard/servers/[id]` and `/dashboard/servers/[id]/files` provide power controls, a live console, and file management. See the [root README](../README.md) for the full picture.

You can start editing the page by modifying `src/app/page.tsx`. The page auto-updates as you edit the file.

Fonts are loaded with [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts): Inter for the interface and JetBrains Mono for the console and editor. UI components are plain [shadcn/ui](https://ui.shadcn.com) (Base UI, neutral theme). Light and dark tokens live in `src/app/globals.css`; the navbar toggle saves your choice in `localStorage`, with the system preference used on a first visit.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
