import { extract_dynamic_fields } from "../src/utils/dynamicFieldExtractor.js";

const sample_text = `SKM EGG PRODUCTS
ISSUANCE / SURRENDER FORM
(Laptop / Desktop / Workstation)
Description Details
Name
Vignesh
Emp. No
-
Department
Production
SAP Asset Code
Laptop
Model
HP
CPU Details
Intel core 5 - 120U
Serial No. & Mfg Year and Date
5CD5368FS2
Domain / Username
L-SKM-VIGPRO.skmegg.com
RAM
16 GB
Network Drive
Nil
Local Drive
477 GB
Local Partition
C-275 GB D-200 GB
Purchased On
2026
Issued On
17-11-2026
Any Remarks
Nil`;

console.log(JSON.stringify(extract_dynamic_fields(sample_text), null, 2));
