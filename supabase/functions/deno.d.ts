// Ambient Deno runtime declarations for editor TypeScript checking of Supabase Edge Functions.
declare namespace Deno {
  export const env: {
    get(key: string): string | undefined;
  };
  export function serve(handler: (req: Request) => Response | Promise<Response>): void;
}
