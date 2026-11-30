begin;

-- Preserve existing inventory, prices and publication state on conflict.
insert into public.store_products(sku,name,slug,collection,description,specifications,seo_title,seo_description,images,unit_amount,one_of_a_kind)
values
  ('majora','MAJORA Snapdragon Drop Earrings','majora','botanicals','Inspired by the Latin botanical name for the snapdragon flower (Antirrhinum majorus), MAJORA celebrates strength, grace, and resilience. Delicately sculpted blossoms and budding flowers cascade along a graceful stem, creating a romantic silver silhouette inspired by the whimsical beauty of a garden in bloom.','Metal: Solid Sterling Silver (.925)
Approx. weight: 3.24g
Length: Approx. 1.25 inches
Closure: Post back with butterfly clasp','MAJORA Snapdragon Drop Earrings | Cédille & Co.','MAJORA Snapdragon Drop Earrings in solid sterling silver.','[{"key":"/assets/MAJORA%20Snapdragon%202.png","alt":"Sterling silver snapdragon drops with stacked blossoms and buds, shown from the front and side"},{"key":"/assets/MAJORA%20Snapdragon%203.png","alt":"Two sterling silver snapdragon drops angled inward, with the posts and butterfly backs visible"}]',28500,false),
  ('wisteria','WISTERIA Vine Stud Earrings','wisteria','botanicals','Named for the botanical genus Wisteria, these earrings celebrate the timeless beauty of devotion, romance, and enduring love. Romantic and effortlessly elegant, the sculpted blossoms cascade in graceful clusters, capturing the enchanting silhouette of wisteria vines draping over the gardens of centuries past.','Metal: Solid Sterling Silver (.925)
Length: Approx. 1.25 inches
Weight: Approx. 5.62g
Closure: Post back with butterfly clasp','WISTERIA Vine Stud Earrings | Cédille & Co.','WISTERIA Vine Stud Earrings in solid sterling silver.','[{"key":"/assets/Wisteria%20earrings%20%601.png","alt":"Sterling silver wisteria drops with cascading blossoms, shown from the front and side"},{"key":"/assets/Wisteria%202.png","alt":"Sterling silver wisteria drops at a second angle, showing the curved petals and earring post"}]',32000,false),
  ('olea','OLEA Olive Branch Stud Earrings','olea','botanicals','Named for the Latin botanical name for the olive tree (Olea europaea), OLEA symbolizes peace, wisdom, and enduring beauty. Delicately sculpted leaves cascade along a graceful branch, creating a refined botanical silver silhouette inspired by the artistry of the ancient Mediterranean. Romantic yet understated, OLEA brings a touch of classical elegance and old-world charm to everyday life.','Metal: Solid Sterling Silver (.925)
Length: Approx. 1.25 inches
Weight: Approx. 5.37g
Closure: Post back with butterfly clasp','OLEA Olive Branch Stud Earrings | Cédille & Co.','OLEA Olive Branch Stud Earrings in solid sterling silver.','[{"key":"/assets/Olea%201.png","alt":"Pair of sterling silver olive branch studs with sculpted leaves and olives, angled toward each other"},{"key":"/assets/Olea%202.png","alt":"Sterling silver olive branch earrings shown face-on and in profile, with the post and butterfly clasp visible"}]',32000,false),
  ('fortuna','FORTUNA Four-Leaf Clover Earrings','fortuna','botanicals','FORTUNA, the Roman goddess of luck and fortune, inspired these vintage-style earrings, which celebrate the enchanting symbolism of the four-leaf clover: faith, hope, love, and good luck. Beautifully crafted in silver, each delicate quatrefoil features white sapphires framed by intricate milgrain accents, reminiscent of the fine craftsmanship of centuries past.','Metal: 925 sterling silver
Gemstones: Four 2mm round white sapphires per earring
Sterling silver weight: 5.3g
Design: Four-leaf clover-inspired quatrefoil','FORTUNA Four-Leaf Clover Earrings | Cédille & Co.','FORTUNA Four-Leaf Clover Earrings in solid sterling silver.','[{"key":"/assets/Fortuna%201.png","alt":"Front and side views of sterling silver clover studs with four white sapphires and milgrain edging"},{"key":"/assets/FORTUNA%202.jpg","alt":"White sapphire quatrefoil studs on a white background, with one earring facing forward and the other in profile"},{"key":"/assets/FORTUNA%203.jpg","alt":"Back and side views of the sterling silver quatrefoil settings and posts"}]',25000,false),
  ('peridotstuds','Natural Peridot Stud Earrings | 10K Yellow Gold','peridotstuds','atelier','A celebration of understated elegance, these one-of-a-kind earrings feature natural oval peridots set in warm 10K yellow gold. The checker-cut facets beautifully capture the light, revealing the gemstones'' enchanting green hues, while the delicate gold settings allow their natural beauty to take center stage.

Part of The Atelier Collection, these earrings embody our appreciation for exceptional gemstones, timeless silhouettes, and the quiet elegance of vintage-inspired fine jewelry.','Metal: 10K yellow gold
Gold weight: 0.73g
Gemstones: Natural peridot
Gemstone quality: AA
Shape: Oval
Cut: Checker cut
Total carat weight: 1.7ct
Style: Stud earrings
Availability: One-of-a-kind','Natural Peridot Stud Earrings | 10K Yellow Gold | Cédille & Co.','Natural Peridot Stud Earrings | 10K Yellow Gold with oval checker-cut gemstones.','[{"key":"/assets/Peridot%201%20%281%29.jpg","alt":"Oval green checker-cut peridot studs in 10K yellow gold, shown from the front and side"},{"key":"/assets/Peridot%202%20%281%29.jpg","alt":"Rear and side views of the oval peridot studs, showing the yellow gold settings and posts"}]',79500,true)
on conflict (sku) do update set
  collection = excluded.collection, description = excluded.description,
  specifications = excluded.specifications, seo_title = excluded.seo_title,
  seo_description = excluded.seo_description, images = excluded.images,
  one_of_a_kind = case when store_products.available + (
    select coalesce(sum(quantity),0) from public.store_orders
    where sku = store_products.sku and status = 'reserved'
  ) <= 1 then excluded.one_of_a_kind else store_products.one_of_a_kind end,
  revision = 1
where store_products.revision = 0 and store_products.description = '' and store_products.images = '[]';

commit;
