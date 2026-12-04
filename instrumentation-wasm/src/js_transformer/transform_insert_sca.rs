use oxc_allocator::Allocator;
use oxc_ast::builder::AstBuilder;
use oxc_parser::Parser;

use super::{
    helpers::{
        generate_code::generate_code,
        insert_code::insert_string_call,
        insert_import_statement::{INSTRUMENT_PACKAGE_LOADED_METHOD_NAME, insert_import_statement},
        select_sourcetype_based_on_enum::select_sourcetype_based_on_enum,
    },
    instructions::FileInstructions,
};

pub fn transform_code_str_insert_sca(
    pkg_name: &str,
    pkg_version: &str,
    agent_version: &str,
    code: &str,
    src_type: &str,
) -> Result<String, String> {
    let allocator = Allocator::default();

    if code.contains(INSTRUMENT_PACKAGE_LOADED_METHOD_NAME) {
        return Err("Code already contains instrument functions".to_string());
    }

    let source_type = select_sourcetype_based_on_enum(src_type);

    let mut parser_result = Parser::new(&allocator, code, source_type).parse();

    if parser_result.fatal_error || parser_result.diagnostics.has_errors() {
        return Err(format!(
            "Error while parsing code: {:?}",
            parser_result.diagnostics
        ));
    }

    let program = &mut parser_result.program;

    let ast_builder = AstBuilder::new(&allocator);

    // Add import / require statement
    insert_import_statement(
        &source_type,
        parser_result.module_record.has_module_syntax,
        &allocator,
        &ast_builder,
        &mut program.body,
        &FileInstructions::default(),
        &[INSTRUMENT_PACKAGE_LOADED_METHOD_NAME],
    );

    insert_string_call(
        &allocator,
        &ast_builder,
        INSTRUMENT_PACKAGE_LOADED_METHOD_NAME,
        &[pkg_name, pkg_version, agent_version],
        &mut program.body,
    );

    Ok(generate_code(program))
}
