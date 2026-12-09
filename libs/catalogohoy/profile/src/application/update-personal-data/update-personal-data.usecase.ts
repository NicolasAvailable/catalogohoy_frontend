import { progressBuilder, UseCase } from '@shared/application';
import { E } from '@shared/domain';
import { BaseProfileService, PersonalData } from '../../domain';

export type UpdatePersonalDataInput = PersonalData;
export type UpdatePersonalDataOutput = Promise<E.Either<Error, void>>;

export class UpdatePersonalDataUseCase extends UseCase<
  UpdatePersonalDataInput,
  UpdatePersonalDataOutput
> {
  constructor(private readonly profileService: BaseProfileService) {
    super(
      progressBuilder()
        .withStart('Validando...')
        .withComplete('Se guardaron tus datos personales')
        .build()
    );
  }

  public async execute(input: UpdatePersonalDataInput): UpdatePersonalDataOutput {
    this.start();
    const result = await this.profileService.updatePersonalData(input);
    this.complete(result);
    return result;
  }
}
