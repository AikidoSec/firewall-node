use oxc_allocator::Allocator;
use oxc_ast::builder::AstBuilder;
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_traverse::traverse_mut;

use super::{
    helpers::{
        code_str_includes_instrument_funcs::code_str_includes_instrument_funcs,
        generate_code::generate_code,
        insert_code::{insert_access_local_var, insert_string_call},
        insert_import_statement::{
            INSTRUMENT_PACKAGE_WRAPPED_METHOD_NAME, insert_import_statement,
        },
        select_sourcetype_based_on_enum::select_sourcetype_based_on_enum,
    },
    instructions::FileInstructions,
    transformer_impl::{Transformer, TraverseState},
};

pub fn transform_code_str(
    pkg_name: &str,
    pkg_version: &str,
    code: &str,
    instructions_json: &str,
    src_type: &str,
    is_bundling: bool,
) -> Result<String, String> {
    let allocator = Allocator::default();

    if code_str_includes_instrument_funcs(code) {
        return Err("Code already contains instrument functions".to_string());
    }

    let file_instructions: FileInstructions =
        serde_json::from_str(instructions_json).expect("Invalid JSON");

    let source_type = select_sourcetype_based_on_enum(src_type);

    let mut parser_result = Parser::new(&allocator, code, source_type).parse();

    if parser_result.fatal_error || parser_result.diagnostics.has_errors() {
        return Err(format!(
            "Error while parsing code: {:?}",
            parser_result.diagnostics
        ));
    }

    let program = &mut parser_result.program;

    // 2 Semantic Analyze
    let semantic = SemanticBuilder::new().build(program);

    if semantic.diagnostics.has_errors() {
        return Err(format!(
            "Error during semantic analysis: {:?}",
            semantic.diagnostics
        ));
    }

    let (scopes, _nodes) = semantic.semantic.into_scoping_and_nodes();

    let ast_builder = AstBuilder::new(&allocator);

    let t = &mut Transformer {
        allocator: &allocator,
        file_instructions: &file_instructions,
        pkg_version,
        ast_builder: &ast_builder,
    };

    let state = TraverseState {};

    traverse_mut(t, &allocator, program, scopes, state);

    // Add import / require statement
    insert_import_statement(
        &source_type,
        parser_result.module_record.has_module_syntax,
        &allocator,
        &ast_builder,
        &mut program.body,
        &file_instructions,
        if is_bundling {
            &[INSTRUMENT_PACKAGE_WRAPPED_METHOD_NAME]
        } else {
            &[]
        },
    );

    if !file_instructions.access_local_variables.is_empty() {
        insert_access_local_var(
            &allocator,
            &ast_builder,
            &file_instructions.identifier,
            &file_instructions.access_local_variables,
            &mut program.body,
        );
    }

    if is_bundling {
        insert_string_call(
            &allocator,
            &ast_builder,
            INSTRUMENT_PACKAGE_WRAPPED_METHOD_NAME,
            &[pkg_name, pkg_version],
            &mut program.body,
        );
    }

    Ok(generate_code(program))
}
