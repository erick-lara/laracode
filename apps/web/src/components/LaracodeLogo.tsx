import logoUrl from "../../../../assets/laracode.svg";

export function LaracodeLogo(props: { readonly className?: string }) {
  return <img src={logoUrl} alt="" className={props.className} />;
}
