import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

async function testRls() {
  const { data, error } = await supabase
    .from('mentors')
    .select('id, full_name, application_status, verified');
  
  if (error) {
    console.error("Error:", error);
    return;
  }
  
  console.log("Found", data.length, "mentors");
  const pending = data.filter(m => m.application_status !== 'approved' || !m.verified);
  console.log("Pending/unverified mentors accessible via anon key:", pending);
}

testRls();
