-- Job types offered: Painting | Wallpaper | Decorative Walls.
-- New price-list categories with SAMPLE rates (edit or rename in Admin once real pricing is set). Run once.
INSERT INTO price_list (category, name, unit, rate, description, sort) VALUES
 ('wallpaper','Wallpaper Removal (SAMPLE)','sq ft',1.25,'Strip existing paper and wash off adhesive',10),
 ('wallpaper','Wall Prep & Primer for Wallpaper (SAMPLE)','sq ft',0.65,'Patch, skim as needed, wallpaper primer/sizing',20),
 ('wallpaper','Wallpaper Install – Standard (SAMPLE)','sq ft',2.75,'Prepasted or paste-the-wall paper, client-supplied rolls',30),
 ('wallpaper','Wallpaper Install – Premium / Grasscloth / Mural (SAMPLE)','sq ft',4.50,'Pattern matching, grasscloth, murals, specialty papers',40),
 ('wallpaper','Wallpaper Hanging Labor (SAMPLE)','hour',75,'Hourly for small areas, borders, repairs',50),
 ('decorative','Accent / Feature Wall (SAMPLE)','each',325,'One wall, color or simple design, includes paint',10),
 ('decorative','Faux Finish – Color Wash / Sponge / Rag (SAMPLE)','sq ft',3.50,'Over a painted base coat',20),
 ('decorative','Limewash / Venetian Plaster (SAMPLE)','sq ft',6.00,'Multi-layer specialty finish',30),
 ('decorative','Stripes / Geometric Pattern (SAMPLE)','sq ft',4.00,'Taped pattern, 2+ colors',40),
 ('decorative','Wainscot / Board & Batten Painting (SAMPLE)','linear ft',8.00,'Paint existing wainscot or board and batten',50),
 ('decorative','Mural / Custom Design Labor (SAMPLE)','hour',85,'Hand-painted murals and custom decorative work',60);
