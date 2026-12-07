-- Older catalogs sold the original product alongside its variants.
ALTER TABLE public.products ADD COLUMN sell_base boolean NOT NULL DEFAULT true;
ALTER TABLE public.products ALTER COLUMN sell_base SET DEFAULT false;
