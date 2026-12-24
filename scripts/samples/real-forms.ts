import type { Box, FieldType } from "@/lib/form/schema";
import type { TruthField } from "./paper";

/**
 * Hand-written ground truth for three real US federal forms. Works of the US government
 * are in the public domain (17 U.S.C. 105). Labels were typed in from the printed page.
 * Box positions come from the fillable fields in the official PDF files. Two were measured on
 * the page: the W-4 signature line, which has no such field, and the yes and no circles of the
 * English Medicare form, whose fields are 5 mm wide around a printed circle of 3 mm.
 */
export type RealForm = { id: string; language: string; title: string; source: string; page: number; fields: TruthField[] };

const box = (x1: number, y1: number, x2: number, y2: number): Box => ({ x1, y1, x2, y2 });

function builder(page: number) {
  const fields: TruthField[] = [];
  let section: string | null = null;
  let filled_by: TruthField["filled_by"] = "person";
  const add = (id: string, label: string, type: FieldType, where: Box | null, extra: Partial<TruthField> = {}) => {
    fields.push({
      id,
      page,
      section,
      label,
      type,
      also: [],
      required: false,
      consent: false,
      filled_by,
      options: [],
      value: null,
      cells: null,
      box: where,
      option_boxes: [],
      ...extra,
    });
  };
  return {
    fields,
    part(name: string, who: TruthField["filled_by"] = "person") {
      section = name;
      filled_by = who;
    },
    add,
    yesNo(id: string, label: string, words: [string, string], first: Box, second: Box) {
      add(id, label, "choice_one", box(first.x1, first.y1, second.x2, second.y2), {
        options: words,
        option_boxes: [first, second],
      });
    },
  };
}

export function medicareEnglish(): RealForm {
  const f = builder(1);
  const yn: [string, string] = ["Yes", "No"];
  f.part("Section A: To be completed by person signing up for Medicare Part B (Medical Insurance)");
  f.add("applicant", "Applicant's name", "text", box(0.0634, 0.1688, 0.6025, 0.1938));
  f.add("applicant_ssn", "Applicant's Social Security Number (SSN)", "id_number", box(0.6067, 0.1718, 0.8553, 0.1911), { cells: 9 });
  f.add("employee", "Employee's name (if different from applicant)", "text", box(0.0605, 0.2078, 0.6012, 0.2341));
  f.add("employee_ssn", "Employee's SSN (if different)", "id_number", box(0.6067, 0.2121, 0.8553, 0.2314), { cells: 9 });
  f.add("employer", "Employer's name", "text", box(0.0588, 0.2487, 0.941, 0.2729));
  f.add("employer_address", "Employer's address", "address", box(0.0588, 0.2878, 0.941, 0.312), { also: ["text"] });
  f.add("city", "City", "text", box(0.0575, 0.327, 0.6559, 0.3545), { also: ["address"] });
  f.add("state", "State", "text", box(0.6627, 0.332, 0.7141, 0.3512), { also: ["address"], cells: 2 });
  f.add("zip", "ZIP code", "text", box(0.7696, 0.332, 0.8982, 0.3512), { also: ["number", "id_number", "address"], cells: 5 });

  f.part("Section B: To be completed by employer", "someone_else");
  f.yesNo("covered", "Is (or was) the applicant covered under an employer group health plan?", yn, box(0.8228, 0.4245, 0.8374, 0.4358), box(0.8879, 0.4245, 0.9032, 0.4358));
  f.add("coverage_started", "If yes, give the date the applicant's coverage started (mm/yyyy)", "date", box(0.5748, 0.4385, 0.7356, 0.4579), { cells: 6 });
  f.yesNo("coverage_end", "Did the coverage end?", yn, box(0.8228, 0.4699, 0.8374, 0.4815), box(0.8879, 0.4699, 0.9031, 0.4815));
  f.add("coverage_ended", "If yes, give the date the applicant's coverage ended (mm/yyyy)", "date", box(0.5684, 0.485, 0.7292, 0.5044), { cells: 6 });
  f.add("worked_from", "When did the employee work for your company? From (mm/yyyy)", "date", box(0.2031, 0.5286, 0.3637, 0.5482), { cells: 6 });
  f.add("worked_to", "When did the employee work for your company? To (mm/yyyy)", "date", box(0.5176, 0.5286, 0.6782, 0.5482), { cells: 6 });
  f.yesNo("still_employed", "Still employed?", yn, box(0.8228, 0.5334, 0.8374, 0.5447), box(0.8879, 0.5334, 0.9032, 0.5447));
  const payer = "If you're a large group health plan and the applicant is disabled, list all months your group health plan was primary payer.";
  f.add("payer_from", `${payer} From (mm/yyyy)`, "date", box(0.2051, 0.5891, 0.3657, 0.6085), { cells: 6 });
  f.add("payer_to", `${payer} To (mm/yyyy)`, "date", box(0.5237, 0.5891, 0.6843, 0.6095), { cells: 6 });
  f.yesNo("hours_bank", "Is (or was) the applicant covered under an Hours Bank Arrangement?", yn, box(0.8228, 0.6563, 0.8374, 0.668), box(0.8882, 0.6563, 0.9031, 0.668));
  f.yesNo("hours_left", "If yes, does the applicant have hours left in reserve?", yn, box(0.8228, 0.6767, 0.8374, 0.688), box(0.8881, 0.6767, 0.9032, 0.688));
  f.add("hours_ended", "Date reserve hours ended or will be used? (mm/yyyy)", "date", box(0.488, 0.7035, 0.6486, 0.723), { cells: 6 });
  f.add("official_signature", "Signature of company official", "signature", box(0.0594, 0.7829, 0.7044, 0.8063));
  f.add("official_date", "Date signed (mm/dd/yyyy)", "signature", box(0.7096, 0.7861, 0.9285, 0.8055), { also: ["date"], cells: 8 });
  f.add("official_title", "Title of company official", "text", box(0.0623, 0.8247, 0.5882, 0.8485));
  f.add("official_phone", "Phone number", "phone", box(0.5988, 0.8264, 0.8722, 0.8458), { cells: 10 });
  return {
    id: "medicare-l564",
    language: "en",
    title: "Medicare Request for Employment Information",
    source: "https://www.cms.gov/medicare/cms-forms/cms-forms/downloads/cms-l564e.pdf (page 2)",
    page: 2,
    fields: f.fields,
  };
}

export function medicareSpanish(): RealForm {
  const f = builder(2);
  const yn: [string, string] = ["SÍ", "No"];
  f.part("SECCIÓN A: Debe completarla la persona que se inscribe a Medicare Parte B (Seguro Médico)");
  f.add("employer", "1. Nombre del Empleador", "text", box(0.0595, 0.1293, 0.672, 0.153));
  f.add("today", "2. Fecha", "date", box(0.6775, 0.1303, 0.9278, 0.1498), { cells: 8 });
  f.add("employer_address", "3. Dirección del Empleador", "address", box(0.0588, 0.1663, 0.9414, 0.1935), { also: ["text"] });
  f.add("city", "Ciudad", "text", box(0.0597, 0.2058, 0.6361, 0.2328), { also: ["address"] });
  f.add("state", "Estado", "text", box(0.6416, 0.2098, 0.6929, 0.2294), { also: ["address"], cells: 2 });
  f.add("zip", "Código Postal", "text", box(0.7427, 0.2098, 0.8718, 0.2294), { also: ["number", "id_number", "address"], cells: 5 });
  f.add("applicant", "4. Nombre del Solicitante", "text", box(0.0597, 0.246, 0.6361, 0.273));
  f.add("applicant_ssn", "5. Número de Seguro Social del Solicitante", "id_number", box(0.6416, 0.2497, 0.9286, 0.2691), { cells: 9 });
  f.add("employee", "6. Nombre del Empleado", "text", box(0.0603, 0.2815, 0.6361, 0.3129));
  f.add("employee_ssn", "7. Número de Seguro Social del Empleado", "id_number", box(0.6416, 0.2894, 0.9286, 0.3089), { cells: 9 });

  f.part("SECCIÓN B: Para ser completada por los empleadores", "someone_else");
  f.yesNo("covered", "1. ¿El solicitante está (o estaba) cubierto bajo el plan de salud grupal del empleador?", yn, box(0.592, 0.3847, 0.6073, 0.3965), box(0.639, 0.3847, 0.6543, 0.3965));
  f.add("coverage_started", "2. Si sí, proporcione la fecha del inicio de la cobertura del solicitante. (mm/aaaa)", "date", box(0.0625, 0.4214, 0.2394, 0.4408), { cells: 6 });
  f.yesNo("coverage_end", "3. ¿Ha terminado la cobertura?", yn, box(0.2629, 0.4512, 0.2782, 0.463), box(0.3102, 0.4512, 0.3253, 0.463));
  f.add("coverage_ended", "4. Si sí, proporcione la fecha en que terminó la cobertura. (mm/aaaa)", "date", box(0.0625, 0.4895, 0.2394, 0.5089), { cells: 6 });
  const worked = "5. ¿Cuándo trabajó el empleado para su compañía?";
  f.add("worked_from", `${worked} Desde: (mm/aaaa)`, "date", box(0.0625, 0.545, 0.2394, 0.5645), { cells: 6 });
  f.add("worked_to", `${worked} Hasta: (mm/aaaa)`, "date", box(0.3567, 0.545, 0.5335, 0.5645), { cells: 6 });
  f.add("still_employed", `${worked} Todavía empleado: (mm/aaaa)`, "date", box(0.6508, 0.545, 0.8276, 0.5645), { cells: 6 });
  const payer = "6. Si usted tiene un plan de salud grupal grande y el solicitante está discapacitado, por favor indique el período de tiempo (cada mes) en el que su plan de salud grupal fue el pagador principal.";
  f.add("payer_from", `${payer} Desde: (mm/aaaa)`, "date", box(0.0625, 0.6185, 0.2394, 0.6379), { cells: 6 });
  f.add("payer_to", `${payer} Hasta: (mm/aaaa)`, "date", box(0.3567, 0.6185, 0.5335, 0.6379), { cells: 6 });
  f.yesNo("hours_bank", "1. ¿Está (o estaba) el solicitante cubierto bajo un Arreglo de Banco de Horas?", yn, box(0.5459, 0.6782, 0.5612, 0.69), box(0.5931, 0.6782, 0.6082, 0.69));
  f.yesNo("hours_left", "2. Si sí, ¿tiene el solicitante horas que le queden en reserva?", yn, box(0.44, 0.7064, 0.4553, 0.7182), box(0.4873, 0.7064, 0.5024, 0.7182));
  f.add("hours_ended", "3. ¿Cuándo las horas de reserva terminaron o se usarán? (mm/aaaa)", "date", box(0.0625, 0.7455, 0.2394, 0.765), { cells: 6 });
  f.add("official_signature", "Firma del Funcionario de la Compañía", "signature", box(0.0592, 0.8132, 0.6494, 0.841));
  f.add("official_date", "Fecha de la firma", "signature", box(0.6557, 0.818, 0.9061, 0.8376), { also: ["date"], cells: 8 });
  f.add("official_title", "Puesto del Funcionario de la Compañía", "text", box(0.0584, 0.8529, 0.5761, 0.8815));
  f.add("official_phone", "Número de teléfono", "phone", box(0.5973, 0.8579, 0.9061, 0.8773), { cells: 10 });
  return {
    id: "medicare-l564-spanish",
    language: "es",
    title: "Solicitud de información sobre el empleo",
    source: "https://www.cms.gov/medicare/cms-forms/cms-forms/downloads/cms-l564s.pdf (all 3 pages)",
    page: 2,
    fields: f.fields,
  };
}

export function taxW4(): RealForm {
  const f = builder(1);
  f.part("Step 1: Enter Personal Information");
  f.add("first_name", "First name and middle initial", "text", box(0.1546, 0.1187, 0.4459, 0.1357));
  f.add("last_name", "Last name", "text", box(0.4487, 0.1187, 0.7753, 0.1357));
  f.add("ssn", "Social security number", "id_number", box(0.7781, 0.1187, 0.9412, 0.1357));
  f.add("address", "Address", "address", box(0.1546, 0.149, 0.7753, 0.166), { also: ["text"] });
  f.add("city", "City or town, state, and ZIP code", "text", box(0.1546, 0.1793, 0.7753, 0.1963), { also: ["address"] });
  const status = [box(0.1882, 0.1995, 0.2013, 0.2096), box(0.1882, 0.2147, 0.2013, 0.2248), box(0.1882, 0.2295, 0.2013, 0.2396)];
  f.add("filing_status", "(c) Filing status", "choice_one", box(0.1882, 0.1995, 0.941, 0.2396), {
    options: [
      "Single or Married filing separately",
      "Married filing jointly or Qualifying surviving spouse",
      "Head of household (Check only if you're unmarried and pay more than half the costs of keeping up a home for yourself and a qualifying individual.)",
    ],
    option_boxes: status,
  });
  f.part("Step 2: Multiple Jobs or Spouse Works");
  f.add("two_jobs", "(c) If there are only two jobs total, you may check this box.", "checkbox", box(0.9216, 0.5025, 0.9347, 0.5126));
  f.part("Step 3: Credits");
  f.add("children", "3(a) Multiply the number of qualifying children under age 17 by $2,300", "money", box(0.6824, 0.5985, 0.787, 0.613), { also: ["number"] });
  f.add("dependents", "3(b) Multiply the number of other dependents by $500", "money", box(0.6824, 0.6143, 0.787, 0.6282), { also: ["number"] });
  const total = "If you do not expect to claim any other credits, add the amounts from Steps 3(a) and 3(b) and enter the total here. Otherwise, use the Credits Worksheet on pages 5 and 6";
  f.add("credits", `3 ${total}`, "money", box(0.8353, 0.6515, 0.9412, 0.6661), { also: ["number"] });
  f.part("Step 4: Other Adjustments");
  f.add("other_income", "4(a) Other income (not from jobs)", "money", box(0.8353, 0.697, 0.9412, 0.7115), { also: ["number"] });
  f.add("deductions", "4(b) Deductions", "money", box(0.8353, 0.7425, 0.9412, 0.757), { also: ["number"] });
  f.add("extra", "4(c) Extra withholding", "money", box(0.8353, 0.7652, 0.9412, 0.7797), { also: ["number"] });
  f.part("Exempt from withholding");
  f.add("exempt", "I claim exemption from withholding for 2027, and I certify that I meet both of the conditions for exemption for 2027.", "checkbox", box(0.9216, 0.8264, 0.9347, 0.8365), { consent: true });
  f.part("Step 5: Sign Here");
  // "Not valid unless you sign it" makes it required.
  f.add("signature", "Employee's signature (This form is not valid unless you sign it.)", "signature", box(0.165, 0.862, 0.73, 0.886), { consent: true, required: true });
  f.add("signed_on", "Date", "signature", box(0.753, 0.862, 0.941, 0.886), { also: ["date"] });
  f.part("Employers Only", "someone_else");
  f.add("employer", "Employer's name and address", "address", box(0.1546, 0.9167, 0.6341, 0.954), { also: ["text", "long_text"] });
  f.add("first_day", "First date of employment", "date", box(0.637, 0.9394, 0.7635, 0.954));
  f.add("ein", "Employer identification number (EIN)", "id_number", box(0.7664, 0.9394, 0.9412, 0.954));
  return {
    id: "tax-w4",
    language: "en",
    title: "Employee's Withholding Certificate",
    source: "https://www.irs.gov/pub/irs-pdf/fw4.pdf (page 1, 2027 version)",
    page: 1,
    fields: f.fields,
  };
}
