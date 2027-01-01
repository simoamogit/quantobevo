fn main() {
    println!("cargo:rerun-if-changed=ui/app.slint");
    println!("cargo:rerun-if-env-changed=QB_SUPABASE_URL");
    println!("cargo:rerun-if-env-changed=QB_SUPABASE_ANON_KEY");
    println!("cargo:rerun-if-env-changed=QB_API_URL");

    slint_build::compile("ui/app.slint").expect("Impossibile compilare ui/app.slint");
}
