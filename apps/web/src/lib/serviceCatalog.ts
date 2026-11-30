/**
 * Common services, grouped (D74, Nasreen 2026-12-01). Offered when a business builds its services list in
 * Settings > Business profile, and on every invoice item next to the business's own services and "Other".
 */
export const SERVICE_GROUPS: Array<{ group: string; items: string[] }> = [
  { group: "Software and IT", items: [
    "Website design", "Website development", "Web application development", "Mobile app development", "Software development",
    "UI/UX design", "E-commerce website", "Website maintenance", "Hosting and domain", "Cloud setup and migration",
    "IT support", "Network setup", "Cybersecurity audit", "Data analytics", "API integration", "Software licence",
  ] },
  { group: "Design and creative", items: [
    "Logo design", "Brand identity", "Graphic design", "Packaging design", "Brochure and print design", "Illustration",
    "Photography", "Video production", "Video editing", "Animation", "Copywriting", "Content writing", "Translation",
  ] },
  { group: "Marketing", items: [
    "Digital marketing", "Social media management", "Search engine optimisation (SEO)", "Pay-per-click advertising",
    "Email marketing", "Influencer campaign", "Market research", "Public relations", "Event management",
  ] },
  { group: "Consulting and professional", items: [
    "Business consulting", "Management consulting", "Project management", "Training and workshops", "Recruitment",
    "Legal services", "Accounting and bookkeeping", "Tax filing", "Audit services", "Payroll processing", "Company registration",
  ] },
  { group: "Maintenance and support", items: [
    "Annual maintenance contract (AMC)", "Repair service", "Installation", "Technical support", "Cleaning services",
    "Security services", "Facility management",
  ] },
  { group: "Construction and interiors", items: [
    "Interior design", "Civil work", "Electrical work", "Plumbing", "Painting", "Carpentry", "Architecture and drawings",
  ] },
  { group: "Logistics and travel", items: [
    "Freight and shipping", "Courier services", "Warehousing", "Transport services", "Travel booking",
  ] },
  { group: "Products and rentals", items: [
    "Product sale", "Equipment rental", "Subscription fee", "Consultation fee", "Retainer fee",
  ] },
];

export const COMMON_SERVICES: string[] = SERVICE_GROUPS.flatMap((g) => g.items);
