use oxc_ast::ast::Program;
use oxc_codegen::{Codegen, CodegenOptions, CommentOptions, LegalComment};

pub fn generate_code(program: &Program) -> String {
    // Todo: Update source map?
    Codegen::new()
        .with_options(CodegenOptions {
            comments: CommentOptions {
                normal: true,
                jsdoc: true,
                annotation: true,
                legal: LegalComment::Inline,
            },
            minify: false,
            // Todo add source map using source_map_path
            ..CodegenOptions::default()
        })
        .build(program)
        .code
}
